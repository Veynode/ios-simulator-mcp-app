import { mkdtempSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";

import { type Box, EDGE, type Element, POSES, type Simulator } from "../messages";
import { quoted } from "../quoted";
import { angleOf, seenBox, turned, upright } from "../turn";
import type { Engines } from "./engines";
import { keysFor, NAMED } from "./keyboard";
import { ask, frontOf, Link, type Look, lookAt, UnreadableError } from "./link";
import { run } from "./run";
import { changeAppearance, isDeaf, open } from "./simctl";
import { strike, type } from "./type";

/** A host may give up on a call after a minute, and then the agent hears nothing of what was done. */
const BUDGET_MS = 45_000;
/** A read of the screen fails now and then, mostly only once. So long is waited before each further try. */
const AGAIN_MS = [500, 1000, 2000, 3000];
/** An animation that never ends is not waited for longer. */
const REST_MS = 3000;
/** After it was waited for in vain: a clock that ticks would hold up every step. */
const RESTLESS_MS = 1000;
/** The app that was seen before is still there when the next one is said to be open. */
const OPEN_MS = 5000;
/** Which app an address opens is not known, and it may be the one that is seen already. */
const ADDRESS_MS = 1500;
const FRAME_MS = 16;
/** It moves for so long, and the other screen is lit then. */
const FOLD_MS = 1200;
const SWIPE_S = 0.3;
const PINCH_S = 0.5;
/** A finger that comes down so near to an edge begins there, which iOS has gestures for. In points. */
const EDGE_POINTS = 3;
/** The fingers of a pinch are so far from its middle at most, of the screen's shorter side. */
const REACH = 0.35;

const point = z.array(z.number()).length(2);
const VOLUME = { "volume-up": 0xe9, "volume-down": 0xea } as const;
const PRESSED = ["home", "lock", "siri", "volume-up", "volume-down", "keyboard", "appearance"] as const;

/** One thing an agent does. Exactly one of those that are no detail of another. */
export const STEP = z
  .object({
    tap: z.union([z.string(), point]).optional().describe("A label from `look`, or [x, y]"),
    hold: z.number().min(0).max(10).optional().describe("Seconds that a tap is held"),
    swipe: z.array(z.number()).length(4).optional().describe("[from x, from y, to x, to y]"),
    seconds: z.number().min(0.05).max(10).optional().describe("How long the swipe takes"),
    pinch: point.optional().describe("The middle of two fingers"),
    scale: z.number().min(0.1).max(10).optional().describe("Of a pinch: over 1 zooms in"),
    type: z
      .string()
      .max(100_000)
      .optional()
      .describe("Text for the field that has the focus. iOS may correct it, as it does for a person"),
    key: z.enum(Object.keys(NAMED) as [keyof typeof NAMED]).optional(),
    press: z
      .enum(PRESSED)
      .optional()
      .describe("`keyboard` shows or hides the one on the screen, `appearance` is dark mode"),
    turn: z.enum(["left", "right"]).optional(),
    fold: z.enum(POSES).optional().describe("iPhone Duo only"),
    open: z
      .string()
      .optional()
      .describe("An app's bundle id, an address, or the path of a built .app to install and start"),
    wait: z.number().min(0).max(30).optional().describe("Seconds. Each step already waits until the screen is at rest"),
  })
  .strict();
export type Step = z.infer<typeof STEP>;

type Shown = Pick<Simulator, "id" | "name" | "system" | "folds">;
type Answer = { text: string; picture?: string; failed: boolean };
/** What is on the screen, everything in points as it is seen. */
type Seen = Look & { boxes: { element: Element; box: Box }[] };

/** What an agent sees and does on a simulator. */
export class Agent {
  readonly #engines: Pick<Engines, "watch">;
  /** The last work on each simulator. */
  readonly #work = new Map<string, Promise<unknown>>();

  constructor(engines: Pick<Engines, "watch">) {
    this.#engines = engines;
  }

  look(shown: Shown, picture: boolean, signal: AbortSignal): Promise<Answer> {
    return this.act(shown, [], picture, signal);
  }

  /**
   * The steps in their order, up to the first that fails, and what is on the screen then. One call after the other on
   * each simulator: it has one screen, and its fingers would mix. `since`: when the call came, by `performance.now`.
   */
  act(shown: Shown, steps: Step[], picture: boolean, signal: AbortSignal, since = performance.now()): Promise<Answer> {
    const own = () => this.#act(shown, steps, picture, signal, since + BUDGET_MS);
    const work = (this.#work.get(shown.id) ?? Promise.resolve()).then(own, own);
    this.#work.set(shown.id, work);
    return work;
  }

  /** `signal`: who asked does not wait for it any more. */
  async #act(shown: Shown, steps: Step[], picture: boolean, signal: AbortSignal, until: number): Promise<Answer> {
    signal.throwIfAborted();
    const { engine, leave } = await this.#engines.watch(shown.id);
    const closing = [leave];
    try {
      const { helper } = engine;
      let seen: Seen | undefined;
      let wrong = "";
      let left = "";
      let patience = REST_MS;
      const link = new Link(`${helper.replace("http", "ws")}/ws`, {
        onDeaf: () => {},
        onTurn: () => {},
        folds: shown.folds,
      });
      closing.push(() => link.close());
      const [isCut] = await Promise.all([steps.some(needsTouch) && isDeaf(shown.id), link.ready]);
      if (isCut) throw new Error(deaf(shown));
      for (const [i, step] of steps.entries()) {
        signal.throwIfAborted();
        left = outOfTime(step, i, steps.length, until - performance.now());
        if (left) break;
        try {
          // Where something is has to be known only then, and it may have moved.
          if (step.tap !== undefined || step.swipe || step.pinch || step.turn)
            seen ??= await see(shown.id, helper, signal);
          await take(step, { shown, helper, link, seen, signal });
        } catch (error) {
          wrong = `Step ${i + 1} of ${steps.length} did not work, and none after it was done: ${messageOf(error)}`;
          break;
        }
        const next = steps[i + 1];
        if (isKeys(step) && (next?.type !== undefined || next?.key)) continue;
        seen = undefined;
        if (next?.wait === undefined) patience = (await rest(helper, patience)) ? REST_MS : RESTLESS_MS;
      }
      seen ??= await see(shown.id, helper, signal).catch((error: unknown) => {
        throw new Error(unread(wrong || left, steps.length, messageOf(error)), { cause: error });
      });
      return {
        text: [wrong || left, describeScreen(shown, seen)].filter(Boolean).join("\n\n"),
        failed: wrong !== "",
        ...(picture && { picture: await pictureOf(helper, seen) }),
      };
    } finally {
      for (const close of closing) close();
    }
  }
}

const deaf = ({ name, id }: Shown) =>
  `Touches do not reach ${name} (${id}), because another program, such as Xcode's Device Hub, uses Xcode's own way to touch it. The person can press “Reconnect touch” on the page of this very simulator: show it to them with the tool \`simulator\`. Its Home Screen starts anew then, and its open apps close.`;

/** Why this step is not begun: there is not time left for it in this call. Empty: there is. */
export function outOfTime({ wait = 0 }: Step, done: number, all: number, left: number): string {
  if (left > wait * 1000) return "";
  const did = done === 0 ? `none of the ${all} steps` : `steps 1 to ${done} of ${all}`;
  return `The time for one call was up: did ${did}. Call again with the rest, from step ${done + 1}.`;
}

/** What to say when the screen cannot be read after the steps: an agent that does not know would repeat them. */
export function unread(before: string, steps: number, why: string): string {
  if (before.endsWith(why)) return before;
  if (before) return `${before}\n\n${why}`;
  if (steps === 0) return why;
  const done = steps === 1 ? "The step was done" : `All ${steps} steps were done`;
  return `${done}, but the screen could not be read after that. Look again before you repeat anything.\n\n${why}`;
}

/** Reads the screen, and again while that fails in a way that often passes. `last`: what is done when it does not. */
export async function patiently<Read>(
  read: () => Promise<Read>,
  last: () => Promise<Read>,
  signal: AbortSignal,
  again = AGAIN_MS,
): Promise<Read> {
  for (const ms of again) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof UnreadableError)) throw error;
      await pause(ms, undefined, { signal });
    }
  }
  return last();
}
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** Another key may follow at once. After a text that is pasted it may not: iOS would leave the text out. */
const isKeys = ({ type: text, key }: Step) => key !== undefined || (text !== undefined && keysFor(text) !== undefined);
const needsTouch = ({ open: opened, wait, turn, fold, press }: Step) =>
  opened === undefined && wait === undefined && !turn && !fold && press !== "appearance" && press !== "home";

/** Waits until nothing moves any more, but not longer than that. Whether it is at rest now. */
async function rest(helper: string, ms: number): Promise<boolean> {
  const answer = await ask(helper, `/ax/settle?timeoutMs=${ms}`, ms);
  const { settle } = (await answer.json()) as { settle?: { settled?: boolean } };
  return settle?.settled ?? true;
}

async function see(id: string, helper: string, signal: AbortSignal): Promise<Seen> {
  const look = await patiently(
    () => lookAt(id, helper),
    () => lookAt(id, helper, true),
    signal,
  );
  const { width, height } = look.size;
  const boxes = look.elements.flatMap((element) => {
    const { x, y, ...of } = seenBox(element, look.orientation);
    const box = { x: x * width, y: y * height, width: of.width * width, height: of.height * height };
    const isThere = box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0;
    return isThere ? [{ element, box }] : [];
  });
  return { ...look, boxes };
}

/** What has other things in it. A button that lies over a row is not in that row. */
const HOLDS = /group|bar$|list|table|collection|scroll|alert|sheet|dialog|window/i;
const sizeOf = ({ width, height }: Box) => width * height;
/** iOS tells of parts of points. */
const isIn = (box: Box, outer: Box) =>
  box.x >= outer.x - 1 &&
  box.y >= outer.y - 1 &&
  box.x + box.width <= outer.x + outer.width + 1 &&
  box.y + box.height <= outer.y + outer.height + 1;

/**
 * Everything after what it lies in, and how deep that is. serve-sim lists it in the order of iOS's tree but without its
 * levels, and at the end what iOS leaves out of that tree, a sidebar for example. So it goes by the places: a thing is
 * in the smallest one before it that is all around it. One that is only covered by a bar comes before the bar.
 */
export function asTree(boxes: Seen["boxes"]): (Seen["boxes"][number] & { depth: number })[] {
  const under = new Map<Seen["boxes"][number] | undefined, Seen["boxes"]>();
  for (const [i, one] of boxes.entries()) {
    const [outer] = boxes
      .slice(0, i)
      .filter(({ element, box }) => HOLDS.test(element.kind) && isIn(one.box, box))
      .toSorted((a, b) => sizeOf(a.box) - sizeOf(b.box));
    under.set(outer, [...(under.get(outer) ?? []), one]);
  }
  const from = (outer: Seen["boxes"][number] | undefined, depth: number): ReturnType<typeof asTree> =>
    (under.get(outer) ?? []).flatMap((one) => [{ ...one, depth }, ...from(one, depth + 1)]);
  return from(undefined, 0);
}

/** One line for each thing on the screen: what it is, its label, x, y, width and height, what it holds and its state. */
export function describeScreen({ name, system, id }: Shown, { app, size, orientation, boxes }: Seen): string {
  const lines = asTree(boxes).map(({ element: { kind, label, value, id: own, disabled }, box, depth }) => {
    const at = [box.x, box.y, box.width, box.height].map(Math.round).join(",");
    const called = label ? ` ${quoted(label)}` : own ? ` (${quoted(own).slice(1, -1)})` : "";
    return `${"  ".repeat(depth)}${kind}${called} ${at}${value ? ` = ${quoted(value)}` : ""}${disabled ? " (disabled)" : ""}`;
  });
  const about = `${name}, ${system}, ${id}: ${app || "no app"}, ${size.width} × ${size.height}, ${orientation.replaceAll("_", " ")}`;
  return [about, ...(lines.length > 0 ? lines : ["It says nothing of what is on the screen: ask for a picture"])].join(
    "\n",
  );
}

/** What only says something. */
const WORDS = new Set(["text", "heading", "image", "group", "GenericElement"]);

/** The middle of the one thing that is called so. */
export function middleOf(name: string, boxes: Seen["boxes"]): [number, number] {
  const plain = (text: string) => text.replaceAll(/\s+/g, " ").trim().toLowerCase();
  const wanted = plain(name);
  if (wanted === "") throw new Error("Say what to tap: a label or a place");
  const ways: ((label: string) => boolean)[] = [
    (label) => label === name,
    (label) => plain(label) === wanted,
    // iOS says what a row has in one label, its title first. In the middle of a sentence it means something else.
    (label) => plain(label).startsWith(wanted),
  ];
  for (const isIt of ways) {
    // An empty field says in its value what it is for.
    const called = boxes.filter(({ element: { label, value = "", id } }) => isIt(label || value) || id === name);
    // A field and the text before it often have one name.
    const used = called.filter(({ element: { kind } }) => !WORDS.has(kind));
    const found = (used.length > 0 ? used : called).toSorted(
      (a, b) => a.box.width * a.box.height - b.box.width * b.box.height,
    );
    const [first] = found;
    if (!first) continue;
    const { x, y, width, height } = first.box;
    const [across, down] = [x + width / 2, y + height / 2];
    // A button and the text in it are one.
    const others = found.filter(
      ({ box }) => across < box.x || across > box.x + box.width || down < box.y || down > box.y + box.height,
    );
    if (others.length === 0) return [across, down];
    const places = [first, ...others].map(
      ({ box }) => `[${Math.round(box.x + box.width / 2)}, ${Math.round(box.y + box.height / 2)}]`,
    );
    throw new Error(`More than one thing is called “${name}”. Tap one of ${places.join(", ")}`);
  }
  throw new Error(`Nothing on the screen is called “${name}”`);
}

type Hand = { shown: Shown; helper: string; link: Link; seen: Seen | undefined; signal: AbortSignal };

async function take(step: Step, { shown: { id, folds }, helper, link, seen, signal }: Hand): Promise<void> {
  const what = (["tap", "swipe", "pinch", "type", "key", "press", "turn", "fold", "open", "wait"] as const).filter(
    (one) => step[one] !== undefined,
  );
  if (what.length !== 1) throw new Error("A step does exactly one thing");
  if (step.tap !== undefined) {
    const [x, y] = typeof step.tap === "string" ? middleOf(step.tap, seen!.boxes) : (step.tap as [number, number]);
    await drag(link, seen!, [x, y, x, y], step.hold ?? 0.05);
  } else if (step.swipe)
    await drag(link, seen!, step.swipe as [number, number, number, number], step.seconds ?? SWIPE_S);
  else if (step.pinch) await pinch(link, seen!, step.pinch as [number, number], step.scale ?? 2);
  else if (step.type !== undefined) arrived(await type(id, link, step.type));
  else if (step.key) arrived(await strike(link, NAMED[step.key]));
  else if (step.press) await press(id, link, step.press);
  else if (step.turn) {
    // serve-sim takes one that it has not turned itself for upright.
    const now = link.orientation === "portrait" ? seen!.orientation : link.orientation;
    link.turn(turned(now, step.turn === "right" ? 1 : -1));
  } else if (step.fold) {
    if (!folds) throw new Error("Only an iPhone Duo folds");
    link.say("fold", { pose: step.fold });
    await pause(FOLD_MS);
  } else if (step.open !== undefined) await bringUp(id, helper, step.open);
  else if (step.wait !== undefined) await pause(step.wait * 1000, undefined, { signal });
}

/** Opens it, and waits until it is what is seen. */
async function bringUp(id: string, helper: string, what: string): Promise<void> {
  const before = await frontOf(helper);
  const app = await open(id, what);
  const until = performance.now() + (app ? OPEN_MS : ADDRESS_MS);
  while (performance.now() < until) {
    const front = await frontOf(helper);
    if (app ? front === app : front !== before) return;
    await pause(100);
  }
}

function arrived(isThere: boolean): void {
  if (!isThere) throw new Error("It did not reach the simulator");
}

/** Where on the upright screen a place is, from 0 to 1. */
function placeOn({ size, orientation }: Seen, x: number, y: number) {
  if (x < 0 || y < 0 || x > size.width || y > size.height)
    throw new Error(`[${x}, ${y}] is not on the screen, which is ${size.width} × ${size.height}`);
  return upright({ x: x / size.width, y: y / size.height }, orientation);
}

/** One after the other, a frame apart, from 0 to 1. */
async function inFrames(seconds: number, draw: (part: number) => void): Promise<void> {
  const begun = performance.now();
  for (let part = 0; part < 1;) {
    await pause(FRAME_MS);
    part = Math.min(1, (performance.now() - begun) / (seconds * 1000));
    draw(part);
  }
}

async function drag(link: Link, seen: Seen, way: [number, number, number, number], seconds: number): Promise<void> {
  const [from, to] = [placeOn(seen, way[0], way[1]), placeOn(seen, way[2], way[3])];
  const edge = edgeAt(from, seen);
  const at = (part: number) => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
  const isLong = way[0] !== way[2] || way[1] !== way[3];
  link.say("touch", { type: "begin", ...at(0), ...(edge && { edge }) });
  if (isLong)
    await inFrames(seconds, (part) => link.say("touch", { type: "move", ...at(part), ...(edge && { edge }) }));
  else await pause(seconds * 1000);
  arrived(await link.sure("touch", { type: "end", ...at(1), ...(edge && { edge }) }));
}

/** Of the upright screen. */
function edgeAt({ x, y }: { x: number; y: number }, { size }: Seen): number {
  const [width, height] = [Math.min(size.width, size.height), Math.max(size.width, size.height)];
  if (y * height > height - EDGE_POINTS) return EDGE.bottom;
  if (y * height < EDGE_POINTS) return EDGE.top;
  if (x * width < EDGE_POINTS) return EDGE.left;
  return x * width > width - EDGE_POINTS ? EDGE.right : EDGE.none;
}

async function pinch(link: Link, seen: Seen, [x, y]: [number, number], scale: number): Promise<void> {
  const { width, height } = seen.size;
  placeOn(seen, x, y);
  // As far apart as there is room for on both sides.
  const far = Math.min(REACH * Math.min(width, height), x, y, width - x, height - y);
  const [from, to] = scale > 1 ? [far / scale, far] : [far, far * scale];
  const at = (part: number) => {
    const off = (from + (to - from) * part) / Math.SQRT2;
    const [one, two] = [placeOn(seen, x - off, y - off), placeOn(seen, x + off, y + off)];
    return { x1: one.x, y1: one.y, x2: two.x, y2: two.y };
  };
  link.say("fingers", { type: "begin", ...at(0) });
  await inFrames(PINCH_S, (part) => link.say("fingers", { type: "move", ...at(part) }));
  arrived(await link.sure("fingers", { type: "end", ...at(1) }));
}

async function press(id: string, link: Link, what: NonNullable<Step["press"]>): Promise<void> {
  if (what === "siri") await link.callSiri();
  else if (what === "keyboard") link.say("keyboard");
  else if (what === "appearance") await changeAppearance(id);
  else if (what === "home" || what === "lock") arrived(await link.sure("button", { button: what }));
  else arrived(await link.sure("button", { button: "", page: 0x0c, usage: VOLUME[what] }));
}

/** As large as the screen is in points, so that a place in it is that place on the screen. */
async function pictureOf(helper: string, { size, orientation }: Look): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), "ios-simulator-look-"));
  try {
    const [whole, small] = [join(folder, "whole.jpg"), join(folder, "small.jpg")];
    // It is upright, however the simulator is turned.
    const taken = await ask(helper, "/screenshot");
    if (!taken.ok) throw new Error("The simulator gives no picture");
    await writeFile(whole, Buffer.from(await taken.arrayBuffer()));
    const sides = [Math.max(size.width, size.height), Math.min(size.width, size.height)].map(String);
    const as = ["--rotate", String(angleOf(orientation)), "-s", "formatOptions", "80"];
    await run(["/usr/bin/sips", "--resampleHeightWidth", ...sides, ...as, whole, "--out", small]);
    return await readFile(small, "base64");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
