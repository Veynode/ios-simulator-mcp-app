import { expect, test } from "bun:test";

import { Pace } from "./pace";

/** What was done, and when: only sleeping takes time. */
function setup() {
  const clock = { time: 1000 };
  const done: [string, number][] = [];
  const pace = new Pace<string>((said) => void done.push([said, clock.time]), {
    now: () => clock.time,
    sleep: (ms) => {
      clock.time += ms;
      return Promise.resolve();
    },
  });
  return { clock, done, pace };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("keeps the person's pauses in a swipe that comes in bundles, of which one was overtaken", async () => {
  const { clock, done, pace } = setup();
  pace.hear(1, [{ at: 0, said: "begin" }]);
  await settled();
  clock.time = 1060;
  pace.hear(3, [
    { at: 60, said: "c" },
    { at: 80, said: "end" },
  ]);
  await settled();
  expect(done).toEqual([["begin", 1000]]);
  pace.hear(2, [
    { at: 20, said: "a" },
    { at: 40, said: "b" },
  ]);
  await settled();
  // The second is late, so all that follow are as late as it.
  expect(done.slice(1)).toEqual([
    ["a", 1060],
    ["b", 1080],
    ["c", 1100],
    ["end", 1120],
  ]);
});

test("is not late for ever: after a pause the next one is done as it comes", async () => {
  const { clock, done, pace } = setup();
  pace.hear(1, [{ at: 0, said: "begin" }]);
  await settled();
  clock.time = 1500;
  pace.hear(2, [{ at: 20, said: "end" }]);
  await settled();
  clock.time = 1900;
  pace.hear(3, [{ at: 890, said: "next" }]);
  await settled();
  expect(done).toEqual([
    ["begin", 1000],
    ["end", 1500],
    ["next", 1900],
  ]);
});
