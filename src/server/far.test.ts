import { afterEach, expect, test } from "bun:test";

import { type FromPage, QUESTIONS, UNIT } from "../messages";
import { Far } from "./far";
import type { Watcher } from "./screens";

const pages: Far[] = [];
afterEach(() => {
  for (const page of pages.splice(0)) page.leave();
});

function setup() {
  const heard: FromPage[] = [];
  const page = new Far(
    { gone: new AbortController() } as Watcher,
    (said) => heard.push(said),
    () => {},
  );
  pages.push(page);
  return { page, heard };
}
const picture = Uint8Array.of(UNIT.delta, 7);
const sound = Uint8Array.of(UNIT.sound, 7);

test("answers at once with a picture, and one question for each", async () => {
  const { page } = setup();
  const questions = [page.next(), page.next()];
  page.sendBinary(picture);
  expect((await questions[0]!).units).toHaveLength(1);
  page.send('{"recording":true}');
  expect(await questions[1]!).toEqual({ number: 2, news: [{ recording: true }], units: [] });
});

test("does not answer with what only describes the picture that comes next", async () => {
  const { page } = setup();
  const question = page.next();
  page.sendBinary(Uint8Array.of(UNIT.description, 1));
  page.sendBinary(Uint8Array.of(UNIT.key, 1));
  expect((await question).units).toHaveLength(2);
});

test("bundles sound, but a picture takes along what waits", async () => {
  const { page } = setup();
  const questions = [page.next(), page.next()];
  const begun = performance.now();
  page.sendBinary(sound);
  page.sendBinary(sound);
  expect((await questions[0]!).units).toHaveLength(2);
  expect(performance.now() - begun).toBeGreaterThan(50);
  page.sendBinary(sound);
  page.sendBinary(picture);
  expect((await questions[1]!).units).toHaveLength(2);
});

test("has more on their way to a page that is further, and spreads the answers", async () => {
  const { page } = setup();
  const questions = Array.from({ length: QUESTIONS }, () => page.next());
  page.sendBinary(picture);
  await questions.shift();
  await Bun.sleep(200);
  // It asks after the answer has come there, and that takes time to come here.
  questions.push(page.next());
  expect(page.most).toBeGreaterThanOrEqual(22);
  expect(page.most).toBeLessThan(30);
  page.sendBinary(picture);
  await questions.shift();
  const begun = performance.now();
  page.sendBinary(picture);
  page.sendBinary(picture);
  expect((await questions.shift()!).units).toHaveLength(2);
  expect(performance.now() - begun).toBeGreaterThan(50);
});

test("hears at once what was seen, also while the rest keeps its pace", async () => {
  const { page, heard } = setup();
  page.say({ number: 2, said: [{ at: 50, said: { seen: 3 } }] });
  expect(heard).toEqual([{ seen: 3 }]);
  // The second bundle was empty, but it was the second.
  page.say({ number: 1, said: [{ at: 0, said: { do: "screenshot" } }] });
  page.say({ number: 3, said: [{ at: 60, said: { do: "elements" } }] });
  await Bun.sleep(100);
  expect(heard).toEqual([{ seen: 3 }, { do: "screenshot" }, { do: "elements" }]);
});

test("tells every open question that it has ended", async () => {
  const { page } = setup();
  const questions = [page.next(), page.next()];
  page.close(1011, "Over");
  expect((await Promise.all(questions)).map(({ ended }) => ended)).toEqual(["Over", "Over"]);
});
