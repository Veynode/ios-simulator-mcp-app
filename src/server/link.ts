import { setTimeout as sleep } from "node:timers/promises";

import type { Element, Orientation, Pose } from "../messages";
import { turned, uprightBox } from "../turn";
import { orientationOf } from "./simctl";

/** The kinds of messages serve-sim takes on its socket, and those it sends. */
const SAY = { touch: 0x03, button: 0x04, fingers: 0x05, key: 0x06, turn: 0x07, keyboard: 0x0c, fold: 0x0e } as const;
const HEAR = { config: 0x82, arrived: 0x84 } as const;

/** By its numbers in USB's table. Held for so long it calls Siri. */
export const SIDE_KEY = { page: 0x0c, usage: 0x30 };
const HELD_MS = 1000;

type Listener = {
  /** Something did not arrive, and nothing will. */
  onDeaf: () => void;
  onTurn: (orientation: Orientation) => void;
  onFold?: (pose: Pose) => void;
  /** It is a Duo. */
  folds: boolean;
};
/** serve-sim finds out a moment later how far a Duo is open. No other one takes long to say what it knows. */
const READY_MS = 5000;
/** It says at once that a touch or a key has arrived. */
const ARRIVE_MS = 5000;

/** What serve-sim knows of the screen. In pixels, upright. */
type Config = { width: number; height: number; orientation?: Orientation; hingeDegrees?: number };
const OPEN = 180;
const poseOf = (hinge: number): Pose => (hinge <= 0 ? "closed" : hinge < OPEN ? "book" : "open");
/** Of a Duo's two screens the inner one is lit from here on. */
const isInner = (hinge = 0): boolean => hinge >= 90;
/** Of a Duo's two screens. */
const DENSITY = 3;

/** With no answer after this there will be none. A Mac that is busy needs seconds for some. */
const ANSWER_MS = 15_000;

/** Asks serve-sim something about its simulator. `ms`: what it may wait itself before it answers. */
export async function ask(helper: string, path: string, ms = 0): Promise<Response> {
  try {
    const answer = await fetch(`${helper}${path}`, { signal: AbortSignal.timeout(ms + ANSWER_MS) });
    // The time is for all of the answer.
    return new Response(await answer.arrayBuffer(), answer);
  } catch (error) {
    throw new Error("The simulator does not answer. It may be busy, or shut down", { cause: error });
  }
}

export const configOf = async (helper: string): Promise<Config> =>
  (await (await ask(helper, "/config")).json()) as Config;
/** By the name that `simctl` has for it. Only a Duo has more than one. */
export const displayOf = ({ hingeDegrees }: Config): string => (isInner(hingeDegrees) ? "primary-1" : "primary");

/** What a page asks of a simulator goes to serve-sim here. */
export class Link {
  readonly #socket: WebSocket;
  /** As serve-sim has it. */
  orientation: Orientation = "portrait";
  readonly #before: Uint8Array<ArrayBuffer>[] = [];
  /** While one folds, serve-sim says all of it many times a second. */
  #told: Orientation | undefined;
  /** Who waits to hear whether something arrived, by its number. */
  readonly #waiting = new Map<number, (arrived: boolean) => void>();
  #count = 0;
  #pose: Pose | undefined;
  #isInner = false;
  /** It is open, and what serve-sim knows of the screen is right. */
  readonly ready: Promise<void>;

  constructor(address: string, { onDeaf, onTurn, onFold, folds }: Listener) {
    this.#socket = new WebSocket(address);
    const { promise, resolve } = Promise.withResolvers<void>();
    this.ready = promise;
    setTimeout(resolve, READY_MS).unref();
    this.#socket.binaryType = "arraybuffer";
    this.#socket.addEventListener("open", () => {
      for (const words of this.#before.splice(0)) this.#socket.send(words);
    });
    this.#socket.addEventListener("message", ({ data }: MessageEvent<ArrayBuffer>) => {
      const bytes = Buffer.from(data);
      if (bytes[0] === HEAR.arrived) {
        const { ack, ok, error } = JSON.parse(bytes.toString("utf8", 1)) as {
          ack: number;
          ok: boolean;
          error?: string;
        };
        if (!ok && error !== undefined) onDeaf();
        this.#waiting.get(ack)?.(ok);
      } else if (bytes[0] === HEAR.config) {
        const { orientation = "portrait", hingeDegrees } = JSON.parse(bytes.toString("utf8", 1)) as Config;
        this.orientation = orientation;
        this.#isInner = isInner(hingeDegrees);
        if (orientation !== this.#told) onTurn((this.#told = orientation));
        const pose = hingeDegrees === undefined ? undefined : poseOf(hingeDegrees);
        if (pose !== undefined && pose !== this.#pose) onFold?.((this.#pose = pose));
        if (!folds || pose !== undefined) resolve();
      }
    });
    this.#socket.addEventListener("close", () => {
      resolve();
      for (const hear of this.#waiting.values()) hear(false);
    });
  }

  /** `orientation`: which way the picture is to be. */
  turn(orientation: Orientation): void {
    // An open Duo is turned by how it is held, and its inner screen is a quarter further than that.
    this.say("turn", { orientation: this.#isInner ? turned(orientation, -1) : orientation });
  }

  say(what: keyof typeof SAY, message: object = {}): void {
    const words = Buffer.from(JSON.stringify(message));
    const whole = Uint8Array.from([SAY[what], ...words]);
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(whole);
    else if (this.#socket.readyState === WebSocket.CONNECTING) this.#before.push(whole);
  }

  /** Answers whether it arrived. serve-sim says so of touches, buttons and keys only. */
  sure(what: "touch" | "button" | "fingers" | "key", message: object = {}): Promise<boolean> {
    if (this.#socket.readyState > WebSocket.OPEN) return Promise.resolve(false);
    const ack = ++this.#count;
    this.say(what, { ...message, ack });
    return new Promise((resolve) => {
      const late = setTimeout(() => this.#waiting.get(ack)?.(false), ARRIVE_MS);
      this.#waiting.set(ack, (arrived) => {
        clearTimeout(late);
        this.#waiting.delete(ack);
        resolve(arrived);
      });
    });
  }

  /** Keys that are held together, by their numbers in USB's table. */
  async press(...usages: number[]): Promise<boolean> {
    const down = usages.map((usage) => this.sure("key", { type: "down", usage }));
    const up = usages.toReversed().map((usage) => this.sure("key", { type: "up", usage }));
    return (await Promise.all([...down, ...up])).every(Boolean);
  }

  /** As on a real one. What serve-sim calls the Siri button restarts the simulator's whole system. */
  async callSiri(): Promise<void> {
    void this.sure("button", { button: "", phase: "down", ...SIDE_KEY });
    await sleep(HELD_MS);
    await this.sure("button", { button: "", phase: "up", ...SIDE_KEY });
  }

  close(): void {
    // What was said last still has to go out.
    setTimeout(() => this.#socket.close(), 100);
  }
}

const HOME_SCREEN = "com.apple.springboard";

export type Snapshot = {
  screen: { width: number; height: number };
  nodes: {
    role?: string;
    type?: string;
    label?: string;
    id?: string;
    value?: string;
    enabled?: boolean;
    frame: { x: number; y: number; w: number; h: number };
  }[];
};

/** serve-sim answered, but not with what is on the screen. */
export class UnreadableError extends Error {}

/** What serve-sim says of why it does not give something. */
async function whyNot(answer: Response): Promise<string> {
  const said = (await answer.json().catch(() => ({}))) as { error?: string; message?: string };
  return said.message || said.error || `serve-sim answers ${answer.status}`;
}

/** What is on the screen now. */
export type Look = {
  elements: Element[];
  app: string;
  orientation: Orientation;
  /** Of the screen as it is seen, in points. */
  size: { width: number; height: number };
};

/**
 * What is on the screen. `blind`: of a Duo, whose size serve-sim says by itself, without the things on it when they
 * cannot be read, so that a picture and a tap at a place still work.
 */
export async function lookAt(id: string, helper: string, blind = false): Promise<Look> {
  const [seen, front, config, orientation = "portrait"] = await Promise.all([
    ask(helper, "/ax/snapshot"),
    frontOf(helper),
    configOf(helper),
    orientationOf(id),
  ]);
  if (!seen.ok && !(blind && config.hingeDegrees !== undefined))
    throw new UnreadableError(`The screen of the simulator cannot be read: ${await whyNot(seen)}`);
  const snapshot = seen.ok ? ((await seen.json()) as Snapshot) : { screen: { width: 0, height: 0 }, nodes: [] };
  const isAcross = orientation.startsWith("landscape");
  if (config.hingeDegrees !== undefined) {
    // What it says of the size is of the outer one of the two screens, also when the inner one is lit.
    const [width, height] = [config.width / DENSITY, config.height / DENSITY];
    snapshot.screen = isAcross ? { width: height, height: width } : { width, height };
  }
  const [short, long] = sidesOf(snapshot);
  return {
    elements: elementsIn(snapshot, front, orientation),
    app: front,
    orientation,
    size: isAcross ? { width: long, height: short } : { width: short, height: long },
  };
}

/** The id of the app that is seen. */
export async function frontOf(helper: string): Promise<string> {
  const answer = await ask(helper, "/foreground");
  return answer.ok ? (((await answer.json()) as { bundleId?: string }).bundleId ?? "") : "";
}

const sidesOf = ({ screen: { width, height } }: Snapshot) =>
  [Math.min(width, height), Math.max(width, height)] as const;

/** An app measures from the corner that is seen as its upper left one, but the Home Screen from the upright one's. */
export function elementsIn(snapshot: Snapshot, app: string, orientation: Orientation): Element[] {
  const isHome = app === HOME_SCREEN;
  const [short, long] = sidesOf(snapshot);
  const { width, height } = isHome ? { width: short, height: long } : snapshot.screen;
  return snapshot.nodes.map(({ role, type, label = "", id, value, enabled, frame }) => ({
    kind: role ?? type ?? "element",
    label,
    ...(id && id !== label && { id }),
    ...(value && { value }),
    ...(enabled === false && { disabled: true as const }),
    ...uprightBox(
      { x: frame.x / width, y: frame.y / height, width: frame.w / width, height: frame.h / height },
      isHome ? "portrait" : orientation,
    ),
  }));
}
