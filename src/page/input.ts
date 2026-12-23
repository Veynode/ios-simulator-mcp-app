import { type Edge, EDGE, type FromPage, type Orientation, type Touch } from "../messages";
import { usageOf } from "./keys";
import { Pair } from "./pair";
import { lowerEdge, upright } from "../turn";
import { Wheel } from "./wheel";

/** So low on the screen iOS takes a swipe up for the one that leads home. */
const FOOT = 0.93;

/** A line of a wheel that counts in those, in px. */
const LINE = 16;

/** Where on the upright screen an event is, from 0 to 1, and where on the one that is seen. */
export function placeOf(canvas: HTMLElement, { clientX, clientY }: MouseEvent, orientation: Orientation) {
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const seen = { x: (clientX - left) / width, y: (clientY - top) / height };
  return { seen, ...upright(seen, orientation) };
}

/**
 * What is done on the canvas goes to the simulator: one finger or two, which a pointer is with the Option key, a wheel
 * and the keys.
 * `dots`: they show where two fingers are. `isUsed`: a press is one of a finger now.
 */
export function listen(
  canvas: HTMLCanvasElement,
  dots: [HTMLElement, HTMLElement],
  send: (message: FromPage) => void,
  orientation: () => Orientation,
  isUsed: () => boolean,
): void {
  type Finger = { id: number; at: { x: number; y: number } };
  /** `two`: by the Option key. `other`: the second real one. */
  let finger: (Finger & { edge: Edge; two: boolean; other?: Finger }) | undefined;
  const pair = new Pair();
  /** Where both fingers are, or would be. */
  const both = (event: MouseEvent) => {
    const places = pair
      .at(placeOf(canvas, event, orientation()).seen, event.shiftKey)
      .map((seen) => upright(seen, orientation()));
    for (const [i, { x, y }] of places.entries()) {
      dots[i]!.hidden = false;
      Object.assign(dots[i]!.style, { left: `${x * 100}%`, top: `${y * 100}%` });
    }
    const [one, two] = places as [(typeof places)[number], (typeof places)[number]];
    return { x1: one.x, y1: one.y, x2: two.x, y2: two.y };
  };
  const noDots = () => {
    pair.end();
    for (const dot of dots) dot.hidden = true;
  };
  const isOf = (event: PointerEvent) => event.pointerId === finger?.id || event.pointerId === finger?.other?.id;
  const touch = (type: Touch["touch"], event: PointerEvent) => {
    if (!finger) return;
    if (finger.two) return send({ fingers: type, ...both(event) });
    const { x, y } = placeOf(canvas, event, orientation());
    const { other } = finger;
    (event.pointerId === other?.id ? other : finger).at = { x, y };
    if (other) send({ fingers: type, x1: finger.at.x, y1: finger.at.y, x2: other.at.x, y2: other.at.y });
    else send({ touch: type, x, y, edge: finger.edge });
  };
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !isUsed()) return;
    if (finger) {
      if (finger.two || finger.other || event.pointerType !== "touch") return;
      finger.other = { id: event.pointerId, at: finger.at };
      canvas.setPointerCapture(event.pointerId);
      return touch("begin", event);
    }
    wheel.end();
    const { seen, ...at } = placeOf(canvas, event, orientation());
    const edge = seen.y >= FOOT ? lowerEdge(orientation()) : EDGE.none;
    finger = { id: event.pointerId, at, edge, two: event.altKey };
    canvas.setPointerCapture(event.pointerId);
    touch("begin", event);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (isOf(event)) touch("move", event);
    else if (!finger && event.altKey && isUsed()) both(event);
    else if (!finger) noDots();
  });
  const lift = (event: PointerEvent) => {
    if (!isOf(event)) return;
    // With one of two both are gone: the one that stays would begin a touch of its own.
    touch("end", event);
    finger = undefined;
    if (!event.altKey) noDots();
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("pointerleave", () => !finger && noDots());
  addEventListener("keyup", (event: KeyboardEvent) => event.key === "Alt" && !finger && noDots());

  const wheel = new Wheel((type, seen) => {
    if (!finger && isUsed()) send({ touch: type, ...upright(seen, orientation()), edge: EDGE.none });
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      // With this key a browser zooms.
      if (event.ctrlKey) return;
      event.preventDefault();
      const { width, height } = canvas.getBoundingClientRect();
      const unit = event.deltaMode === event.DOM_DELTA_LINE ? LINE : 1;
      const way = { x: (-event.deltaX * unit) / width, y: (-event.deltaY * unit) / height };
      wheel.turn(placeOf(canvas, event, orientation()).seen, way);
    },
    { passive: false },
  );

  const held = new Set<number>();
  const key = (event: KeyboardEvent) => {
    const usage = usageOf(event.code);
    const isDown = event.type === "keydown";
    if (usage === undefined || (isDown && !isUsed())) return;
    event.preventDefault();
    if (isDown) held.add(usage);
    else if (!held.delete(usage)) return;
    send({ key: isDown ? "down" : "up", usage });
    // A Mac does not say when a key is let go while ⌘ is held.
    if (!isDown && event.key === "Meta") letGo();
  };
  const letGo = () => {
    for (const usage of held) send({ key: "up", usage });
    held.clear();
  };
  canvas.addEventListener("keydown", key);
  canvas.addEventListener("keyup", key);
  canvas.addEventListener("blur", letGo);
}
