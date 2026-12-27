import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { Units } from "./units";

const PROGRAM = fileURLToPath(new URL("../../native/smaller", import.meta.url));
/** What the program is told, and says, beside the units of the video. */
const LONGEST = 16;
const MORE = 17;
const SIZE = 18;

/** Without it the page gets the video as it is. */
export class SmallerError extends Error {}

export type Smaller = {
  /** The longer side is to have so many pixels. */
  longest: (pixels: number) => void;
  /** So many pictures more may come. Of those that there is no room for only the newest counts. */
  more: (pictures: number) => void;
  units: AsyncIterable<Uint8Array>;
};
type Options = {
  longest: number;
  more: number;
  /** How large the simulator's own pictures are. */
  onSize: (size: { width: number; height: number }) => void;
};

function unitOf(kind: number, data: Uint8Array): Buffer {
  const head = Buffer.alloc(5);
  head.writeUInt32BE(data.length + 1);
  head[4] = kind;
  return Buffer.concat([head, data]);
}

function numbered(kind: number, value: number): Buffer {
  const data = Buffer.alloc(4);
  data.writeUInt32BE(value);
  return unitOf(kind, data);
}

/** Makes the video of a simulator smaller, for a page on a phone, and leaves out what does not change. */
export function smaller(video: AsyncIterable<Buffer>, { longest, more, onSize }: Options, program = PROGRAM): Smaller {
  const child = spawn(program, []);
  const ended = once(child, "close").then(
    ([code]) => code as number | null,
    (error: Error) => error,
  );
  const wrong = text(child.stderr).catch(() => "");
  // It may have ended by itself.
  child.stdin.on("error", () => {});
  const say = (unit: Buffer) => child.stdin.writable && child.stdin.write(unit);
  say(numbered(LONGEST, longest));
  say(numbered(MORE, more));

  // Who waits for it to read on would wait for ever.
  let release = () => {};
  void ended.then(() => release());

  const feed = async () => {
    const units = new Units();
    try {
      for await (const part of video) {
        for (const unit of units.take(part)) say(unitOf(unit[0]!, unit.subarray(1)));
        if (!child.stdin.writable) return;
        if (!child.stdin.writableNeedDrain) continue;
        await new Promise<void>((go) => {
          release = go;
          child.stdin.once("drain", go);
        });
      }
    } finally {
      child.stdin.end();
    }
  };

  async function* read(): AsyncGenerator<Uint8Array> {
    let hasFed = false;
    const feeding = feed().finally(() => (hasFed = true));
    // Whoever reads this hears of it below.
    feeding.catch(() => {});
    try {
      const units = new Units();
      try {
        for await (const part of child.stdout)
          for (const unit of units.take(part as Buffer)) {
            if (unit[0] !== SIZE) {
              yield unit;
              continue;
            }
            const size = new DataView(unit.buffer, unit.byteOffset);
            onSize({ width: size.getUint32(1), height: size.getUint32(5) });
          }
      } catch {
        // How it ended says more.
      }
      const how = await ended;
      if (!hasFed || how !== 0)
        throw new SmallerError(how instanceof Error ? how.message : (await wrong).trim() || "It has ended");
      await feeding;
    } finally {
      child.kill();
    }
  }

  return {
    longest: (pixels) => void say(numbered(LONGEST, pixels)),
    more: (pictures) => void say(numbered(MORE, pictures)),
    units: read(),
  };
}
