import { expect, test } from "bun:test";

import { Aim } from "./aim";

const right = (from: number) => (from + 1) % 4;

test("goes on from where the device is on its way to, for as long as that takes", () => {
  let now = 0;
  const aim = new Aim<number>(() => now);
  expect(aim.next(0, right)).toBe(1);
  now = 100;
  expect(aim.next(0, right)).toBe(2);
  now = 200;
  expect(aim.next(1, right)).toBe(3);
  // It did not turn at all, or was turned by something else.
  now = 5000;
  expect(aim.next(0, right)).toBe(1);
});

test("forgets it for another device", () => {
  const aim = new Aim<number>(() => 0);
  aim.next(0, right);
  aim.forget();
  expect(aim.next(3, right)).toBe(0);
});
