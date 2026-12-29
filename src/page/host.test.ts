import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

import { addressOf } from "./host";

test("the address of a recording leads back to it, whatever is in its name", () => {
  const path = "/private/tmp/a & b/Recording - 50% #1? - 2026-01-02 at 03.04.05 (2).mp4";
  expect(fileURLToPath(addressOf(path))).toBe(path);
  const onWindows = "C:\\Users\\Zoë\\a b.mp4";
  expect(fileURLToPath(addressOf(onWindows), { windows: true })).toBe(onWindows);
});
