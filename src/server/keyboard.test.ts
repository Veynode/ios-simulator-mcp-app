import { expect, test } from "bun:test";

import { keysFor } from "./keyboard";

test("finds the keys of a text, by their numbers in USB's table", () => {
  expect(keysFor("aZ1!")).toEqual([[4], [225, 29], [30], [225, 30]]);
  // Around the gaps, where a miscount would shift all that follow.
  expect(keysFor("0\n\b\t -_\\|;:/?")).toEqual([
    [39],
    [40],
    [42],
    [43],
    [44],
    [45],
    [225, 45],
    [49],
    [225, 49],
    [51],
    [225, 51],
    [56],
    [225, 56],
  ]);
});

test("says so when a text is on no keyboard of America", () => {
  expect(keysFor("你好")).toBeUndefined();
  expect(keysFor("a\0")).toBeUndefined();
});
