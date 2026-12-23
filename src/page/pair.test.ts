import { expect, test } from "bun:test";

import { Pair } from "./pair";

test("the second finger is across the middle, which shift takes along", () => {
  const pair = new Pair();
  const rounded = (x: number, y: number, together: boolean) =>
    pair.at({ x, y }, together).map((place) => [place.x, place.y].map((part) => Math.round(part * 100)));
  // There is no way yet that it could go along.
  expect(rounded(0.6, 0.5, true)).toEqual([
    [60, 50],
    [40, 50],
  ]);
  expect(rounded(0.7, 0.6, true)).toEqual([
    [70, 60],
    [50, 60],
  ]);
  expect(rounded(0.8, 0.6, false)).toEqual([
    [80, 60],
    [40, 60],
  ]);
  pair.end();
  expect(rounded(0.8, 0.6, false)).toEqual([
    [80, 60],
    [20, 40],
  ]);
});
