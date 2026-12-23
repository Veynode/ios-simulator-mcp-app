import { expect, test } from "bun:test";

import type { Orientation } from "../messages";
import { elementsIn } from "./link";

/** Where one thing on an iPad is, as serve-sim told it in each turn: seen at the same place each time. */
const node = (x: number, y: number, w: number, h: number) => ({ label: "One", frame: { x, y, w, h } });
const upright = { width: 756, height: 1158 };
const across = { width: 1158, height: 756 };
const one = (screen: typeof upright, app: string, orientation: Orientation, at: ReturnType<typeof node>) => {
  const { x, y, width, height } = elementsIn({ screen, nodes: [at] }, app, orientation)[0]!;
  return [x * 756, y * 1158, width * 756, height * 1158].map(Math.round);
};

test("puts what an app has on the upright picture, whichever way the app is turned", () => {
  const app = "com.apple.Preferences";
  expect(one(upright, app, "portrait", node(348, 216, 80, 27))).toEqual([348, 216, 80, 27]);
  expect(one(across, app, "landscape_left", node(360, 216, 80, 27))).toEqual([216, 718, 27, 80]);
  expect(one(across, app, "landscape_right", node(360, 216, 80, 27))).toEqual([513, 360, 27, 80]);
  expect(one(upright, app, "portrait_upside_down", node(348, 216, 80, 27))).toEqual([328, 915, 80, 27]);
});

test("leaves what the Home Screen has where it is, for it does not measure from its turned corner", () => {
  const home = "com.apple.springboard";
  expect(one(across, home, "landscape_right", node(450, 753, 96, 72))).toEqual([450, 753, 96, 72]);
  expect(one(upright, home, "portrait_upside_down", node(272, 651, 72, 96))).toEqual([272, 651, 72, 96]);
});
