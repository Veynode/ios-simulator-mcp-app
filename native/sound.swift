import AudioToolbox
import CoreAudio
import CoreGraphics
import Foundation

// Writes what one simulator plays to its output, until that is closed: pieces of Opus (48 kHz, two channels, 20 ms), each
// after its length in four bytes. The Mac itself is silent about it meanwhile. An app in a simulator plays as a program of
// the Mac, so macOS can give the sound of just these. After a change: `bun run build:native`.
//
//   sound <the process of the simulator's launchd>

let rate = 48000.0
let channels: UInt32 = 2
let frames: UInt32 = 960
let system = AudioObjectID(kAudioObjectSystemObject)

enum Failure: Int32 { case broken = 1, notAllowed = 3 }

func end(_ failure: Failure, _ why: String) -> Never {
  FileHandle.standardError.write(Data((why + "\n").utf8))
  exit(failure.rawValue)
}

func sure(_ status: OSStatus, _ what: String) {
  if status != noErr { end(.broken, "\(what): \(status)") }
}

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
}

// Without it macOS gives silence, and no error.

typealias Preflight = @convention(c) (CFString, CFDictionary?) -> Int32
typealias Request = @convention(c) (CFString, CFDictionary?, @escaping @convention(block) (Bool) -> Void) -> Void

/// Whoever may record the screen may record the sound too. Else macOS asks the person, once.
func isAllowed() -> Bool {
  if CGPreflightScreenCaptureAccess() { return true }
  guard let tcc = dlopen("/System/Library/PrivateFrameworks/TCC.framework/TCC", RTLD_NOW),
    let preflight = dlsym(tcc, "TCCAccessPreflight"), let request = dlsym(tcc, "TCCAccessRequest")
  else { return true }
  let service = "kTCCServiceAudioCapture" as CFString
  let known = unsafeBitCast(preflight, to: Preflight.self)(service, nil)
  if known != 2 { return known == 0 }
  let answered = DispatchSemaphore(value: 0)
  var isGranted = false
  unsafeBitCast(request, to: Request.self)(service, nil) {
    isGranted = $0
    answered.signal()
  }
  answered.wait()
  return isGranted
}

// Which programs are the simulator's

func parent(of pid: pid_t) -> pid_t {
  var info = proc_bsdinfo()
  let size = Int32(MemoryLayout<proc_bsdinfo>.size)
  return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size ? pid_t(info.pbi_ppid) : 0
}

/// Those that have to do with sound.
func programs(of launchd: pid_t) -> [AudioObjectID] {
  var list = address(kAudioHardwarePropertyProcessObjectList)
  var size: UInt32 = 0
  AudioObjectGetPropertyDataSize(system, &list, 0, nil, &size)
  var all = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &list, 0, nil, &size, &all) == noErr else { return [] }
  return all.filter { program in
    var its = address(kAudioProcessPropertyPID)
    var pid: pid_t = 0
    var size = UInt32(MemoryLayout<pid_t>.size)
    return AudioObjectGetPropertyData(program, &its, 0, nil, &size, &pid) == noErr && parent(of: pid) == launchd
  }
}

// The way out

/// Keeps what macOS gives until there is enough for a piece.
final class Encoder {
  private var converter: AudioConverterRef!
  private var waiting: [Float] = []
  private var piece: [Float] = []
  private var packet = [UInt8](repeating: 0, count: 4000)

  init(from given: AudioStreamBasicDescription) {
    var from = AudioStreamBasicDescription(
      mSampleRate: given.mSampleRate, mFormatID: kAudioFormatLinearPCM,
      mFormatFlags: kAudioFormatFlagsNativeFloatPacked, mBytesPerPacket: 4 * channels, mFramesPerPacket: 1,
      mBytesPerFrame: 4 * channels, mChannelsPerFrame: channels, mBitsPerChannel: 32, mReserved: 0)
    var to = AudioStreamBasicDescription(
      mSampleRate: rate, mFormatID: kAudioFormatOpus, mFormatFlags: 0, mBytesPerPacket: 0, mFramesPerPacket: frames,
      mBytesPerFrame: 0, mChannelsPerFrame: channels, mBitsPerChannel: 0, mReserved: 0)
    sure(AudioConverterNew(&from, &to, &converter), "The sound cannot be made smaller")
    var bits: UInt32 = 96_000
    AudioConverterSetProperty(converter, kAudioConverterEncodeBitRate, 4, &bits)
  }

  func take(_ samples: UnsafeBufferPointer<Float>) {
    waiting.append(contentsOf: samples)
    // The converter may ask for more than one piece when it has to change the rate.
    while waiting.count >= Int(frames * channels) * 2 {
      let isWhole = packet.withUnsafeMutableBytes { bytes in
        var list = AudioBufferList(
          mNumberBuffers: 1,
          mBuffers: AudioBuffer(mNumberChannels: channels, mDataByteSize: 4000, mData: bytes.baseAddress))
        var count: UInt32 = 1
        var about = AudioStreamPacketDescription()
        let status = AudioConverterFillComplexBuffer(
          converter,
          { _, count, list, _, me in
            Unmanaged<Encoder>.fromOpaque(me!).takeUnretainedValue().give(count, list)
          }, Unmanaged.passUnretained(self).toOpaque(), &count, &list, &about)
        guard status == noErr, count == 1, about.mDataByteSize > 0 else { return false }
        write(UnsafeRawBufferPointer(rebasing: bytes[..<Int(about.mDataByteSize)]))
        return true
      }
      if !isWhole { return }
    }
  }

  private func give(_ count: UnsafeMutablePointer<UInt32>, _ list: UnsafeMutablePointer<AudioBufferList>) -> OSStatus {
    let taken = min(Int(count.pointee * channels), waiting.count)
    piece = Array(waiting[..<taken])
    waiting.removeFirst(taken)
    count.pointee = UInt32(taken) / channels
    piece.withUnsafeMutableBytes { bytes in
      // `piece` stays as it is until the converter asks again.
      list.pointee.mBuffers = AudioBuffer(
        mNumberChannels: channels, mDataByteSize: UInt32(bytes.count), mData: bytes.baseAddress)
    }
    return noErr
  }

  private func write(_ bytes: UnsafeRawBufferPointer) {
    var out = withUnsafeBytes(of: UInt32(bytes.count).bigEndian) { Data($0) }
    out.append(contentsOf: bytes)
    out.withUnsafeBytes { all in
      var at = 0
      while at < all.count {
        let written = Darwin.write(STDOUT_FILENO, all.baseAddress! + at, all.count - at)
        if written <= 0 { exit(0) }
        at += written
      }
    }
  }
}

// The way in

let work = DispatchQueue(label: "sound")

/// Hears these programs until it is closed. macOS does not let the programs of one that is there be changed.
@available(macOS 14.4, *)
final class Listener {
  let programs: [AudioObjectID]
  private var tap = AudioObjectID(0)
  private var device = AudioObjectID(0)
  private var player: AudioDeviceIOProcID?

  init(to programs: [AudioObjectID]) {
    self.programs = programs
    let wanted = CATapDescription(stereoMixdownOfProcesses: programs)
    wanted.isPrivate = true
    wanted.muteBehavior = .mutedWhenTapped
    sure(AudioHardwareCreateProcessTap(wanted, &tap), "macOS does not give the sound")
    let its = [kAudioSubTapUIDKey: wanted.uuid.uuidString, kAudioSubTapDriftCompensationKey: true] as [String: Any]
    let parts: [String: Any] = [
      kAudioAggregateDeviceNameKey: "Simulator sound",
      kAudioAggregateDeviceUIDKey: UUID().uuidString,
      kAudioAggregateDeviceIsPrivateKey: true,
      kAudioAggregateDeviceTapListKey: [its],
    ]
    sure(AudioHardwareCreateAggregateDevice(parts as CFDictionary, &device), "macOS does not give the sound")
    var about = address(kAudioTapPropertyFormat)
    var format = AudioStreamBasicDescription()
    var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    sure(AudioObjectGetPropertyData(tap, &about, 0, nil, &size, &format), "The sound has no format")
    let encoder = Encoder(from: format)
    sure(
      AudioDeviceCreateIOProcIDWithBlock(&player, device, work) { _, input, _, _, _ in
        let buffer = input.pointee.mBuffers
        guard let samples = buffer.mData?.assumingMemoryBound(to: Float.self) else { return }
        encoder.take(UnsafeBufferPointer(start: samples, count: Int(buffer.mDataByteSize) / 4))
      }, "The sound does not start")
    sure(AudioDeviceStart(device, player), "The sound does not start")
  }

  func close() {
    AudioDeviceStop(device, player)
    if let player { AudioDeviceDestroyIOProcID(device, player) }
    AudioHardwareDestroyAggregateDevice(device)
    AudioHardwareDestroyProcessTap(tap)
  }
}

// Together

guard #available(macOS 14.4, *) else { end(.broken, "Sound needs macOS 14.4 or newer") }
guard CommandLine.arguments.count == 2, let launchd = pid_t(CommandLine.arguments[1]) else {
  end(.broken, "Which simulator?")
}
signal(SIGPIPE, SIG_IGN)
if !isAllowed() { end(.notAllowed, "macOS does not allow it") }

var listener = Listener(to: programs(of: launchd))
// Apps come and go.
var programsAre = address(kAudioHardwarePropertyProcessObjectList)
AudioObjectAddPropertyListenerBlock(system, &programsAre, DispatchQueue.main) { _, _ in
  let now = programs(of: launchd)
  if now == listener.programs { return }
  listener.close()
  listener = Listener(to: now)
}

// Whoever started this closes its input when it goes away, however that happens.
FileHandle.standardInput.readabilityHandler = { if $0.availableData.isEmpty { exit(0) } }
dispatchMain()
