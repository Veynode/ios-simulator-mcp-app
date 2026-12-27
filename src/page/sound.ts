const OPUS = { codec: "opus", sampleRate: 48_000, numberOfChannels: 2 };
/** So long a piece waits before it is heard, for the next ones to be there in time. From far away they come bundled. */
const LEAD_S = 0.08;
const FAR_LEAD_S = 0.12;
/** Once it is this late some of it is left out, else the sound would stay behind the picture. */
const LATEST_S = 0.4;

export type Player = { play: (piece: Uint8Array<ArrayBuffer>) => void; close: () => void };

export const canHear = () => typeof AudioDecoder !== "undefined";

/** Plays pieces of Opus. It has to be opened by a press: a browser lets no page make a sound by itself. */
export function openPlayer(isFar: boolean, onEnd: (why: string) => void): Player {
  const lead = isFar ? FAR_LEAD_S : LEAD_S;
  const context = new AudioContext({ sampleRate: OPUS.sampleRate, latencyHint: "interactive" });
  // It fails when this is closed before.
  context.resume().catch(() => {});
  let next = 0;
  let time = 0;
  let isLate = false;
  const decoder = new AudioDecoder({
    output: (data) => {
      const { numberOfFrames: frames, numberOfChannels: channels, sampleRate } = data;
      const sound = context.createBuffer(channels, frames, sampleRate);
      for (let i = 0; i < channels; i++) data.copyTo(sound.getChannelData(i), { planeIndex: i, format: "f32-planar" });
      data.close();
      const now = context.currentTime;
      if (next < now) next = now + lead;
      isLate = next > now + (isLate ? lead : LATEST_S);
      if (isLate) return;
      const source = new AudioBufferSourceNode(context, { buffer: sound });
      source.connect(context.destination);
      source.start(next);
      next += sound.duration;
    },
    error: (error) => onEnd(error.message),
  });
  decoder.configure(OPUS);
  return {
    play: (piece) => {
      if (decoder.state !== "configured") return;
      decoder.decode(new EncodedAudioChunk({ type: "key", timestamp: time, data: piece }));
      // They come one after the other: the time is only there to tell them apart.
      time += 20_000;
    },
    close: () => {
      if (decoder.state !== "closed") decoder.close();
      void context.close();
    },
  };
}
