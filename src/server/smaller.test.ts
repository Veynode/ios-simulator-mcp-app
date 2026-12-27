import { expect, test } from "bun:test";

import { UNIT } from "../messages";
import { type Smaller, SmallerError, smaller } from "./smaller";

/** A white box that moves on grey, in three pictures of 320 x 640, as units. */
const VIDEO = Buffer.from(
  [
    "AAAAKwEBZAAf/+EAGWdkAB+ssgKAo2AiAAADAAIAAAMA8B4wZJABAAZo68PLIsAAAABjAgAAAF5liIQI//71J/n+niwtbszFRkSTDRcLEts9",
    "AAFQ0KserF1S0XXgGsAAA8A2NMAADtYKpNckEYTq6swkx7XDs5z3hJko97AAAAMAAAMAAAMAAAMAAAMAAAMAAAMAABSxAAAALgMAAAApQZo7",
    "EI/94QAf30bvcr5RkJMi4+OtEJE0UuSy+oQN4ANLUB82iwAAU0AAAAAuAwAAAClBmk8IZMphH//8hAB0fRQbhlOaeACOXDyt1e53tH50o9gI",
    "IiXPAACtgQ==",
  ].join(""),
  "base64",
);

const unit = (kind: number, data: Uint8Array) => {
  const head = Buffer.alloc(5);
  head.writeUInt32BE(data.length + 1);
  head[4] = kind;
  return Buffer.concat([head, data]);
};

async function* video(...parts: Buffer[]): AsyncGenerator<Buffer> {
  yield* parts;
}

async function allOf({ units }: Smaller): Promise<Uint8Array[]> {
  const all: Uint8Array[] = [];
  for await (const one of units) all.push(one);
  return all;
}
const options = { longest: 160, more: 8, onSize: () => {} };

test("makes the newest picture smaller of those that come at once, wherever the video is cut", async () => {
  const sizes: { width: number; height: number }[] = [];
  const cut = [VIDEO.subarray(0, 3), VIDEO.subarray(3, 90), VIDEO.subarray(90)];
  const given = { ...options, onSize: (size: (typeof sizes)[number]) => sizes.push(size) };
  const units = await allOf(smaller(video(...cut), given));
  expect(units.map(([kind]) => kind)).toEqual([UNIT.description, UNIT.key]);
  expect(sizes).toEqual([{ width: 320, height: 640 }]);
});

test("says when the video is none that it can read", async () => {
  const wrong = allOf(smaller(video(unit(UNIT.description, Buffer.of(1, 2, 3))), options));
  await expect(wrong).rejects.toThrow(new SmallerError("The video does not say what it is"));
});

test("hands on why the video broke off", async () => {
  async function* broken(): AsyncGenerator<Buffer> {
    yield VIDEO;
    throw new Error("aborted");
  }
  const wrong = allOf(smaller(broken(), options));
  await expect(wrong).rejects.toThrow("aborted");
  await expect(wrong).rejects.not.toBeInstanceOf(SmallerError);
});

test("says when its program is not there", async () => {
  const wrong = allOf(smaller(video(), options, "/nowhere/smaller"));
  await expect(wrong).rejects.toBeInstanceOf(SmallerError);
});
