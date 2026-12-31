import { afterEach, expect, jest, test } from "bun:test";

import { InUse } from "./in-use";

afterEach(() => void jest.useRealTimers());

test("a chat is told of a device that another one used a short while ago, and of no other", () => {
  jest.useFakeTimers({ now: 0 });
  const used = new InUse();
  used.take("phone", "a");
  used.take("tablet", undefined);
  expect(used.warning("phone", "Phone", "a")).toBe("");
  expect(used.warning("tablet", "Tablet", "b")).toBe("");
  // A host that does not say whose a call is.
  expect(used.warning("phone", "Phone", undefined)).toBe("");
  jest.advanceTimersByTime(2 * 60_000);
  expect(used.warning("phone", "Phone", "b")).toStartWith("Another chat used Phone 2 min ago");
  jest.advanceTimersByTime(3 * 60_000);
  expect(used.warning("phone", "Phone", "b")).toBe("");
});

test("nothing is told of a device that was shut down since", () => {
  const used = new InUse();
  used.take("phone", "a");
  used.forget("phone");
  expect(used.warning("phone", "Phone", "b")).toBe("");
});
