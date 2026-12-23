import { type Box, type Edge, EDGE, type Orientation } from "./messages";

type Point = { x: number; y: number };

/** The way round, clockwise. */
const ROUND: Orientation[] = ["portrait", "landscape_left", "portrait_upside_down", "landscape_right"];

const BACK: Record<Orientation, Orientation> = {
  portrait: "portrait",
  landscape_left: "landscape_right",
  portrait_upside_down: "portrait_upside_down",
  landscape_right: "landscape_left",
};

/** How far the device is turned on the page, in degrees. */
export const angleOf = (orientation: Orientation): number => ROUND.indexOf(orientation) * 90;

/** `by`: 1 for a quarter to the right, -1 to the left. */
export const turned = (orientation: Orientation, by: 1 | -1): Orientation =>
  ROUND.at((ROUND.indexOf(orientation) + by) % ROUND.length)!;

/** Where on the upright screen something is that is seen there on the turned one. Both from 0 to 1. */
export function upright({ x, y }: Point, orientation: Orientation): Point {
  if (orientation === "landscape_left") return { x: y, y: 1 - x };
  if (orientation === "landscape_right") return { x: 1 - y, y: x };
  if (orientation === "portrait_upside_down") return { x: 1 - x, y: 1 - y };
  return { x, y };
}

/** The same of a box. */
export function uprightBox({ x, y, width, height }: Box, orientation: Orientation): Box {
  const from = upright({ x, y }, orientation);
  const to = upright({ x: x + width, y: y + height }, orientation);
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  };
}

/** The other way: where a box on the upright screen is seen on the turned one. */
export const seenBox = (box: Box, orientation: Orientation): Box => uprightBox(box, BACK[orientation]);

/** Which edge of the upright screen is the lower one that is seen. */
export const lowerEdge = (orientation: Orientation): Edge =>
  [EDGE.bottom, EDGE.right, EDGE.top, EDGE.left][ROUND.indexOf(orientation)]!;
