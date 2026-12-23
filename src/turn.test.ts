import { expect, test } from "bun:test";

import { EDGE, type Orientation } from "./messages";
import { angleOf, lowerEdge, turned, upright } from "./turn";

const all: Orientation[] = ["portrait", "landscape_left", "portrait_upside_down", "landscape_right"];

/** What CSS does with a point when it turns the device: clockwise, around the middle. */
function seenAt({ x, y }: { x: number; y: number }, angle: number) {
  const turn = (angle * Math.PI) / 180;
  const [across, down] = [x - 0.5, y - 0.5];
  return {
    x: 0.5 + across * Math.cos(turn) - down * Math.sin(turn),
    y: 0.5 + across * Math.sin(turn) + down * Math.cos(turn),
  };
}

test("finds the place on the upright screen that is seen on the turned one", () => {
  const place = { x: 0.2, y: 0.9 };
  for (const orientation of all) {
    const { x, y } = upright(seenAt(place, angleOf(orientation)), orientation);
    expect(x).toBeCloseTo(place.x);
    expect(y).toBeCloseTo(place.y);
  }
});

test("the lower edge that is seen is the one that a place there is at", () => {
  const edges = { "0.5,1": EDGE.bottom, "1,0.5": EDGE.right, "0.5,0": EDGE.top, "0,0.5": EDGE.left };
  for (const orientation of all) {
    const { x, y } = upright({ x: 0.5, y: 1 }, orientation);
    expect(lowerEdge(orientation)).toBe(edges[`${x},${y}` as keyof typeof edges]);
  }
});

test("goes all the way round, in both directions", () => {
  for (const by of [1, -1] as const) {
    let orientation: Orientation = "portrait";
    const been = new Set<Orientation>();
    for (let i = 0; i < 4; i++) been.add((orientation = turned(orientation, by)));
    expect(been.size).toBe(4);
    expect(orientation).toBe("portrait");
  }
});
