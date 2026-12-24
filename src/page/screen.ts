import { type FromPage, type ToPage, UNIT, type Watch } from "../messages";
import { far } from "./far";
import { type Hearer, near, type Way } from "./near";

/** With more than so many waiting to be decoded, the server is to hold back. */
const MOST_WAITING = 2;

type Listener = {
  /** The first picture is there, or one of another size. */
  onPicture: () => void;
  onNews: (news: ToPage) => void;
  onSound: (piece: Uint8Array<ArrayBuffer>) => void;
  /** It has ended by itself. `isLost`: nobody said so, and it may be there again soon. */
  onEnd: (why: string, isLost: boolean) => void;
};

export type Watching = { send: (message: FromPage | Blob) => void; leave: () => void };

/** The server is on another computer than this page, which stays so. */
let isAway = false;
/** Only then the page costs somebody's data, and is on a device that may go to sleep. */
export const isFar = () => isAway;

/** Shows a simulator's screen on the canvas. */
export function watch(
  { address, ticket }: Watch,
  canvas: HTMLCanvasElement,
  { onPicture, onNews, onSound, onEnd }: Listener,
): Watching {
  const stop = new AbortController();
  const { signal } = stop;
  const end = (why: string, isLost = false) => {
    if (signal.aborted) return;
    stop.abort();
    onEnd(why, isLost);
  };
  signal.addEventListener("abort", () => {
    way.leave();
    if (decoder.state !== "closed") decoder.close();
  });

  const pen = canvas.getContext("2d")!;
  let drawn = false;
  const draw = (picture: VideoFrame | ImageBitmap, width: number, height: number) => {
    const isOther = !drawn || canvas.width !== width || canvas.height !== height;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    pen.drawImage(picture, 0, 0);
    picture.close();
    drawn = true;
    if (isOther) onPicture();
  };

  /** Pictures the server has not been told about. */
  let owed = 0;
  const settle = () => {
    if (owed === 0 || decoder.decodeQueueSize > MOST_WAITING) return;
    way.seen(owed);
    owed = 0;
  };
  const decoder = new VideoDecoder({
    output: (frame) => draw(frame, frame.displayWidth, frame.displayHeight),
    error: (error) => end(error.message),
  });
  decoder.addEventListener("dequeue", settle);

  let count = 0;
  const units: Record<number, (data: Uint8Array<ArrayBuffer>) => void> = {
    [UNIT.description]: (description) => {
      // The profile, what it keeps to, and the level: they are in the name of the codec.
      const codec = `avc1.${[...description.subarray(1, 4)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
      decoder.configure({ codec, description, optimizeForLatency: true });
    },
    [UNIT.key]: (data) => decode("key", data),
    [UNIT.delta]: (data) => decode("delta", data),
    [UNIT.sound]: onSound,
    // What is there before the video is.
    [UNIT.still]: (data) =>
      void createImageBitmap(new Blob([data], { type: "image/jpeg" })).then(
        (still) => (drawn || signal.aborted ? still.close() : draw(still, still.width, still.height)),
        () => {},
      ),
  };
  const decode = (type: "key" | "delta", data: Uint8Array<ArrayBuffer>) => {
    owed++;
    // They are shown as they come: the time is only there to tell them apart.
    if (decoder.state === "configured") decoder.decode(new EncodedVideoChunk({ type, timestamp: count++, data }));
    settle();
  };

  const hearer: Hearer = {
    onNews,
    onUnit: (unit) => {
      try {
        units[unit[0]!]?.(unit.subarray(1));
      } catch (error) {
        end(error instanceof Error ? error.message : String(error));
      }
    },
    onEnd: end,
  };
  const goRound = () => {
    isAway = true;
    way = far(ticket, hearer);
  };
  let way: Way;
  if (isAway) goRound();
  else way = near(address, hearer, goRound);
  return { send: (message) => way.send(message), leave: () => stop.abort() };
}
