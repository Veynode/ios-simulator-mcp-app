// Makes serve-sim's video smaller, for a page on a phone: it has fewer points than the simulator, and pays for each in
// memory, in battery and in data. What rests is not sent again. Reads units from its input and writes such to its
// output, as `src/server/units.ts` has them: four bytes for the length, one for the kind, and the data. It ends with its
// input. After a change: `bun run build:native`.
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation
import ImageIO
import UniformTypeIdentifiers
import VideoToolbox

/// The kinds of `UNIT` in `src/messages.ts`, and those of `src/server/smaller.ts`.
enum Kind {
  static let description: UInt8 = 1
  static let key: UInt8 = 2
  static let delta: UInt8 = 3
  static let still: UInt8 = 4
  /// How many points the longer side is to have, in four bytes.
  static let longest: UInt8 = 16
  /// So many pictures more may go out, in four bytes.
  static let more: UInt8 = 17
  /// Goes out: how wide and high the simulator's own pictures are, in four bytes each.
  static let size: UInt8 = 18
}

/// A picture that does not change is sent again so often: each time it becomes a little clearer.
let AGAIN = 6
let FPS = 60
/// Nobody sees a point change by less, of 255.
let TRACE: UInt8 = 4
/// For each point of a picture. More is no better to see, at the size it has on a phone.
let BITS = 0.035
/// After so many pictures in a row that cannot be read or made it gives up, and the page gets the video as it is.
let WRONG = 30
/// No picture has as many bytes.
let LARGEST = 1 << 26
/// The decoder and the encoder are programs of the system, and one that hangs never answers.
let HANGS: UInt64 = 3_000_000_000

func fail(_ why: String) -> Never {
  FileHandle.standardError.write(Data((why + "\n").utf8))
  exit(1)
}

func write(_ kind: UInt8, _ data: Data) {
  var unit = Data(capacity: 5 + data.count)
  unit.append(bytes(data.count + 1))
  unit.append(kind)
  unit.append(data)
  unit.withUnsafeBytes { bytes in
    var at = 0
    while at < bytes.count {
      let count = Foundation.write(1, bytes.baseAddress! + at, bytes.count - at)
      if count < 0 && errno == EINTR { continue }
      if count <= 0 { exit(0) }
      at += count
    }
  }
}

func bytes(_ number: Int) -> Data { withUnsafeBytes(of: UInt32(number).bigEndian) { Data($0) } }

func number(_ data: Data) -> Int { data.reduce(0) { $0 << 8 | Int($1) } }

/// All of it happens on one thread, one unit after the other.
final class Smaller {
  private var longest = 1600
  private var more = 0
  private var format: CMVideoFormatDescription?
  private var decoder: VTDecompressionSession?
  private var encoder: VTCompressionSession?
  private var scaler: VTPixelTransferSession?
  private var pool: CVPixelBufferPool?
  private var size = (width: 0, height: 0)
  private var whole = (width: 0, height: 0)
  /// What the simulator shows now, and whether that has been sent.
  private var newest: CVPixelBuffer?
  private var isNew = false
  /// What was sent last, and how often.
  private var last: CVPixelBuffer?
  private var times = 0
  private var count: Int64 = 0
  private var hasDescribed = false
  private var wrong = 0

  func take(_ kind: UInt8, _ data: Data) {
    switch kind {
    case Kind.description: describe(data)
    case Kind.key, Kind.delta: decode(data)
    case Kind.still: still(data)
    case Kind.longest:
      longest = max(160, number(data))
      // It is sent anew in the other size, also when nothing on it changes.
      last = nil
      isNew = newest != nil
    case Kind.more: more += number(data)
    default: break
    }
  }

  /// How large the simulator's own pictures are, before the first of that size.
  private func tell(_ width: Int, _ height: Int) {
    if (width, height) == whole { return }
    whole = (width, height)
    write(Kind.size, bytes(width) + bytes(height))
  }

  /// Before the video there is one picture. The encoder may take a second to begin, and longer when others use it.
  private func still(_ jpeg: Data) {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: longest,
    ]
    let made = NSMutableData()
    guard let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int,
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
      let target = CGImageDestinationCreateWithData(made, UTType.jpeg.identifier as CFString, 1, nil)
    else { return }
    CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: 0.5] as CFDictionary)
    guard CGImageDestinationFinalize(target) else { return }
    tell(width, height)
    write(Kind.still, made as Data)
  }

  private func check(_ isGood: Bool, _ what: String, _ status: OSStatus) {
    wrong = isGood ? 0 : wrong + 1
    if wrong >= WRONG { fail("\(what) (\(status))") }
  }

  private func describe(_ avcc: Data) {
    guard let next = formatOf(avcc) else { fail("The video does not say what it is") }
    format = next
    if let decoder { VTDecompressionSessionInvalidate(decoder) }
    decoder = nil
    let wanted: [CFString: Any] = [
      kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
      kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary,
    ]
    let status = VTDecompressionSessionCreate(
      allocator: nil, formatDescription: next, decoderSpecification: nil, imageBufferAttributes: wanted as CFDictionary,
      outputCallback: nil, decompressionSessionOut: &decoder)
    guard status == noErr, let decoder else { fail("The video cannot be read (\(status))") }
    VTSessionSetProperty(decoder, key: kVTDecompressionPropertyKey_RealTime, value: kCFBooleanTrue)
  }

  private func decode(_ data: Data) {
    guard let decoder, let format else { return }
    var block: CMBlockBuffer?
    var sample: CMSampleBuffer?
    var length = data.count
    guard
      CMBlockBufferCreateWithMemoryBlock(
        allocator: nil, memoryBlock: nil, blockLength: length, blockAllocator: nil, customBlockSource: nil,
        offsetToData: 0, dataLength: length, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block) == noErr,
      let block,
      data.withUnsafeBytes({
        CMBlockBufferReplaceDataBytes(
          with: $0.baseAddress!, blockBuffer: block, offsetIntoDestination: 0, dataLength: length)
      }) == noErr,
      CMSampleBufferCreateReady(
        allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: 1, sampleTimingEntryCount: 0,
        sampleTimingArray: nil, sampleSizeEntryCount: 1, sampleSizeArray: &length, sampleBufferOut: &sample) == noErr,
      let sample
    else { return }
    // Without a flag it answers before it returns.
    VTDecompressionSessionDecodeFrame(decoder, sampleBuffer: sample, flags: [], infoFlagsOut: nil) {
      [self] status, _, image, _, _ in
      check(status == noErr, "The pictures cannot be read", status)
      guard status == noErr, let image else { return }
      newest = image
      isNew = true
    }
  }

  /// The newest picture, when the page has room for one. Those that came meanwhile are left out.
  func send() {
    guard more > 0, isNew, let newest else { return }
    isNew = false
    guard let picture = scaled(newest) else { return }
    if let last, isSame(last, picture) {
      if times >= AGAIN { return }
      times += 1
    } else {
      times = 0
    }
    last = picture
    encode(picture)
  }

  private func scaled(_ image: CVPixelBuffer) -> CVPixelBuffer? {
    let (width, height) = (CVPixelBufferGetWidth(image), CVPixelBufferGetHeight(image))
    tell(width, height)
    let scale = min(1, Double(longest) / Double(max(width, height)))
    // The video has its colours for two points each way at once.
    let even = { (one: Int) in max(2, Int((Double(one) * scale / 2).rounded()) * 2) }
    let next = (width: even(width), height: even(height))
    if next != size || pool == nil {
      size = next
      last = nil
      pool = nil
      let wanted: [CFString: Any] = [
        kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        kCVPixelBufferWidthKey: size.width, kCVPixelBufferHeightKey: size.height,
        kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary,
      ]
      CVPixelBufferPoolCreate(nil, nil, wanted as CFDictionary, &pool)
      begin()
    }
    if scaler == nil {
      VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &scaler)
      if let scaler {
        VTSessionSetProperty(
          scaler, key: kVTPixelTransferPropertyKey_DownsamplingMode, value: kVTDownsamplingMode_Average)
      }
    }
    var made: CVPixelBuffer?
    guard let pool, let scaler, CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made) == noErr, let made,
      VTPixelTransferSessionTransferImage(scaler, from: image, to: made) == noErr
    else { return nil }
    return made
  }

  private func begin() {
    if let encoder { VTCompressionSessionInvalidate(encoder) }
    encoder = nil
    hasDescribed = false
    // Else a decoder waits for some pictures before it gives the first one.
    let quick = [kVTVideoEncoderSpecification_EnableLowLatencyRateControl: kCFBooleanTrue!] as CFDictionary
    for specification in [quick, nil] where encoder == nil {
      VTCompressionSessionCreate(
        allocator: nil, width: Int32(size.width), height: Int32(size.height), codecType: kCMVideoCodecType_H264,
        encoderSpecification: specification, imageBufferAttributes: nil, compressedDataAllocator: nil,
        outputCallback: nil, refcon: nil, compressionSessionOut: &encoder)
    }
    guard let encoder else { fail("The video cannot be made smaller") }
    let rate = max(1_000_000, Double(size.width * size.height * FPS) * BITS)
    let properties: [(CFString, Any)] = [
      (kVTCompressionPropertyKey_RealTime, true),
      (kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_High_AutoLevel),
      (kVTCompressionPropertyKey_AllowFrameReordering, false),
      (kVTCompressionPropertyKey_AverageBitRate, Int(rate)),
      (kVTCompressionPropertyKey_ExpectedFrameRate, FPS),
      // The phone keeps as many old pictures as this says, whether they are needed or not.
      (kVTCompressionPropertyKey_ReferenceBufferCount, 1),
      // Nothing is lost on the way, so only the first one stands by itself.
      (kVTCompressionPropertyKey_MaxKeyFrameInterval, Int32.max),
    ]
    for (key, value) in properties { VTSessionSetProperty(encoder, key: key, value: value as CFTypeRef) }
  }

  private func encode(_ picture: CVPixelBuffer) {
    guard let encoder else { return }
    count += 1
    VTCompressionSessionEncodeFrame(
      encoder, imageBuffer: picture, presentationTimeStamp: CMTime(value: count, timescale: CMTimeScale(FPS)),
      duration: .invalid, frameProperties: nil, infoFlagsOut: nil
    ) { [self] status, _, sample in
      if status != noErr { check(false, "The pictures cannot be made smaller", status) }
      guard status == noErr, let sample, let block = CMSampleBufferGetDataBuffer(sample) else { return }
      let attached = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]]
      let isKey = attached?.first?[kCMSampleAttachmentKey_NotSync] as? Bool != true
      if isKey, !hasDescribed, let format = CMSampleBufferGetFormatDescription(sample), let avcc = avccOf(format) {
        hasDescribed = true
        write(Kind.description, avcc)
      }
      var data = Data(count: CMBlockBufferGetDataLength(block))
      let length = data.count
      data.withUnsafeMutableBytes {
        _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: $0.baseAddress!)
      }
      write(isKey ? Kind.key : Kind.delta, data)
      more -= 1
    }
    // So that all stays on this one thread.
    VTCompressionSessionCompleteFrames(encoder, untilPresentationTimeStamp: .invalid)
  }

  /// The simulator's own video is not without loss: what rests still changes by a trace.
  private func isSame(_ one: CVPixelBuffer, _ other: CVPixelBuffer) -> Bool {
    CVPixelBufferLockBaseAddress(one, .readOnly)
    CVPixelBufferLockBaseAddress(other, .readOnly)
    defer {
      CVPixelBufferUnlockBaseAddress(one, .readOnly)
      CVPixelBufferUnlockBaseAddress(other, .readOnly)
    }
    for plane in 0..<CVPixelBufferGetPlaneCount(one) {
      guard let a = CVPixelBufferGetBaseAddressOfPlane(one, plane)?.assumingMemoryBound(to: UInt8.self),
        let b = CVPixelBufferGetBaseAddressOfPlane(other, plane)?.assumingMemoryBound(to: UInt8.self)
      else { return false }
      let (toA, toB) = (CVPixelBufferGetBytesPerRowOfPlane(one, plane), CVPixelBufferGetBytesPerRowOfPlane(other, plane))
      let width = CVPixelBufferGetWidthOfPlane(one, plane) * (plane == 0 ? 1 : 2)
      for y in 0..<CVPixelBufferGetHeightOfPlane(one, plane) {
        let (rowA, rowB) = (a + y * toA, b + y * toB)
        if memcmp(rowA, rowB, width) == 0 { continue }
        var most: UInt8 = 0
        for x in 0..<width { most = max(most, max(rowA[x], rowB[x]) &- min(rowA[x], rowB[x])) }
        if most > TRACE { return false }
      }
    }
    return true
  }
}

/// What stands before the first picture (ISO/IEC 14496-15, 5.2.4.1): one SPS and one PPS are all serve-sim gives.
func formatOf(_ avcc: Data) -> CMVideoFormatDescription? {
  let bytes = [UInt8](avcc)
  var sets: [[UInt8]] = []
  var at = 5
  for mask: UInt8 in [0x1f, 0xff] {
    guard at < bytes.count else { return nil }
    let count = Int(bytes[at] & mask)
    at += 1
    for _ in 0..<count {
      guard at + 2 <= bytes.count else { return nil }
      let length = Int(bytes[at]) << 8 | Int(bytes[at + 1])
      guard at + 2 + length <= bytes.count else { return nil }
      sets.append(Array(bytes[at + 2..<at + 2 + length]))
      at += 2 + length
    }
  }
  guard sets.count >= 2 else { return nil }
  let kept = sets.map { set in
    let pointer = UnsafeMutablePointer<UInt8>.allocate(capacity: set.count)
    pointer.initialize(from: set, count: set.count)
    return pointer
  }
  defer { kept.forEach { $0.deallocate() } }
  var format: CMVideoFormatDescription?
  CMVideoFormatDescriptionCreateFromH264ParameterSets(
    allocator: nil, parameterSetCount: sets.count, parameterSetPointers: kept.map { UnsafePointer($0) },
    parameterSetSizes: sets.map(\.count), nalUnitHeaderLength: 4, formatDescriptionOut: &format)
  return format
}

func avccOf(_ format: CMFormatDescription) -> Data? {
  let atoms = CMFormatDescriptionGetExtension(
    format, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms)
  return (atoms as? [String: Any])?["avcC"] as? Data
}

/// Ends this when one round of work takes too long.
final class Watch: @unchecked Sendable {
  private let lock = NSLock()
  /// Of a clock that stands still while the computer sleeps.
  private var since: UInt64?

  init() {
    Thread.detachNewThread { [self] in
      while true {
        Thread.sleep(forTimeInterval: 0.5)
        if let since = lock.withLock({ since }), DispatchTime.now().uptimeNanoseconds > since + HANGS { fail("It hangs") }
      }
    }
  }

  func begin() { lock.withLock { since = DispatchTime.now().uptimeNanoseconds } }
  func end() { lock.withLock { since = nil } }
}

setvbuf(stdout, nil, _IONBF, 0)
let watch = Watch()
let smaller = Smaller()
var waiting = Data()
var part = [UInt8](repeating: 0, count: 1 << 18)
while true {
  let count = read(0, &part, part.count)
  if count < 0 && errno == EINTR { continue }
  // Nobody holds its input any more.
  if count <= 0 { break }
  watch.begin()
  waiting.append(contentsOf: part[0..<count])
  while waiting.count >= 4 {
    let length = number(waiting.prefix(4))
    guard length > 0, length <= LARGEST else { fail("What comes is no video") }
    guard waiting.count >= 4 + length else { break }
    let start = waiting.startIndex + 4
    autoreleasepool { smaller.take(waiting[start], Data(waiting[start + 1..<start + length])) }
    waiting.removeFirst(4 + length)
  }
  // Of all that has come only the newest: else it would never catch up again.
  autoreleasepool { smaller.send() }
  watch.end()
  // Else it keeps what it has read.
  waiting = Data(waiting)
}
