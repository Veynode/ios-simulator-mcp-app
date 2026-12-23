import { afterEach, beforeEach, expect, test } from "bun:test";

import { Wheel } from "./wheel";

/** Stands in for the browser's frames, 16 ms each. */
let frames: (() => void)[] = [];
let now = 0;
const real = { performance, request: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame };
beforeEach(() => {
  [frames, now] = [[], 0];
  globalThis.performance = { now: () => now } as Performance;
  globalThis.requestAnimationFrame = (frame) => frames.push(() => frame(now));
  globalThis.cancelAnimationFrame = () => (frames = []);
});
afterEach(() => {
  globalThis.performance = real.performance;
  globalThis.requestAnimationFrame = real.request;
  globalThis.cancelAnimationFrame = real.cancel;
});
function settle() {
  while (frames.length > 0) {
    now += 16;
    for (const frame of frames.splice(0)) frame();
  }
}

function setup() {
  const touches: { type: string; y: number }[] = [];
  const wheel = new Wheel((type, { y }) => touches.push({ type, y }));
  return { wheel, touches };
}

test("one notch of a wheel is a drag as long as it, which is slow at last", () => {
  const { wheel, touches } = setup();
  wheel.turn({ x: 0.5, y: 0.5 }, { x: 0, y: -0.2 });
  settle();
  const [begin, ...moves] = touches;
  const end = moves.pop()!;
  expect(begin).toEqual({ type: "begin", y: 0.5 });
  expect(new Set(moves.map(({ type }) => type))).toEqual(new Set(["move"]));
  expect(end.type).toBe("end");
  expect(end.y).toBeCloseTo(0.3);
  // Else iOS lets the list go on by itself.
  expect(Math.abs(moves.at(-2)!.y - end.y)).toBeLessThan(0.002);
});

test("leaves out what is so short that it would be a tap", () => {
  const { wheel, touches } = setup();
  wheel.turn({ x: 0.5, y: 0.5 }, { x: 0, y: 0.01 });
  settle();
  expect(touches).toEqual([]);
});

test("takes hold again at an edge, and goes as far as it was turned", () => {
  const { wheel, touches } = setup();
  wheel.turn({ x: 0.5, y: 0.5 }, { x: 0, y: -1.2 });
  settle();
  let [gone, from] = [0, 0];
  for (const { type, y } of touches) {
    if (type === "begin") from = y;
    if (type === "end") gone += y - from;
  }
  expect(gone).toBeCloseTo(-1.2);
  expect(touches.filter(({ type }) => type === "begin").length).toBe(
    touches.filter(({ type }) => type === "end").length,
  );
});
