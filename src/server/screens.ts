import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { get, type IncomingMessage } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebSocket } from "ws";

import {
  type Deed,
  type Fingers,
  type FromPage,
  type Heard,
  PORTS,
  type Said,
  type Simulator,
  type ToPage,
  type Touch,
  UNIT,
  type Watch,
} from "../messages";
import { type Door, openDoor } from "./door";
import type { Engine, Engines } from "./engines";
import { Far } from "./far";
import { keep, newFile } from "./files";
import { frameOf } from "./frame";
import { fromText } from "./from-page";
import { KEY, keysFor } from "./keyboard";
import { configOf, displayOf, Link, lookAt, SIDE_KEY } from "./link";
import {
  changeAppearance,
  giveClipboard,
  isDeaf,
  orientationOf,
  screenshot,
  simulators,
  takeClipboard,
} from "./simctl";
import { type Smaller, SmallerError, smaller } from "./smaller";
import { soundOf } from "./sound";
import { type } from "./type";
import { Units } from "./units";

/** So long a page has to connect. */
const TICKET_MS = 30_000;
/** So many pictures are on their way to a page on this computer at most. Then serve-sim waits, and leaves some out. */
const AHEAD = 8;
/** So many pixels the longer side of the screen has for a page that does not say how many it needs. */
const LONGEST = 1440;
/** So long serve-sim records at most. */
const FILM_MS = 30 * 60_000;
/** The system's encoder hangs at times, when others use it too. So often in a row it is begun again. */
const TRIES = 3;
/** After so long it did work. */
const WORKS_MS = 30_000;
export const SHUT_DOWN = "The simulator was shut down";
/** What is copied is in the simulator's clipboard after this. */
const COPIED_MS = 300;
/** What is pasted is in the app after this. What is typed at once would come before it. */
const PASTED_MS = 200;
/** `framed`: the page has its frame already. `longest`: as a page says it later, when that changes. */
type Shown = Pick<Simulator, "id" | "name" | "folds"> & { framed?: boolean | undefined; longest?: number | undefined };
export type Watcher = {
  shown: Shown;
  gone: AbortController;
  engine?: Engine;
  link?: Link;
  /** The finger is down there, or both are. */
  down?: Touch | Fingers | undefined;
  /** And these keys of a keyboard and of the device, by their usage. */
  keys: Set<number>;
  sides: Map<number, { page: number; usage: number }>;
  /** What stops the recording that this page has begun. Null: it is about to begin. */
  recording?: string | null | undefined;
  /** Ends what is heard. */
  sound?: AbortController | undefined;
  /** Makes the pictures smaller for a page that is somewhere else, and then keeps count of them too. */
  smaller?: Smaller | undefined;
  longest: number;
  /** So many pictures it may have on their way to the page. */
  room: number;
  /** So many are, when they come as they are. */
  ahead: number;
  /** It waits for the page. */
  more?: (() => void) | undefined;
  /** One text is typed after the other. */
  typing: Promise<unknown>;
};
/** One that watches: on a connection of its own, or by way of its host. */
export type Page = {
  readonly data: Watcher;
  /** So many pictures are on their way to it at most. */
  readonly most: number;
  send: (news: string) => unknown;
  sendBinary: (unit: Uint8Array) => unknown;
  close: (code?: number, why?: string) => void;
};

const watcherOf = (shown: Shown): Watcher => ({
  shown,
  gone: new AbortController(),
  longest: shown.longest ?? LONGEST,
  keys: new Set(),
  sides: new Map(),
  room: 0,
  ahead: 0,
  typing: Promise.resolve(),
});

/**
 * Gives pages the screens of simulators, and takes what they do there. One on this computer connects here itself, and
 * brings a ticket that it was given through its host: any other page in a browser could connect here too. One that is
 * somewhere else has its host carry everything.
 */
export class Screens {
  readonly #engines: Pick<Engines, "watch">;
  readonly #makeSmaller: typeof smaller;
  readonly #tickets = new Map<string, Shown>();
  readonly #pages = new Set<Page>();
  readonly #far = new Map<string, Far>();
  #door: Promise<Door> | undefined;
  onShutDown?: (id: string) => void;

  constructor(engines: Pick<Engines, "watch">, makeSmaller: typeof smaller = smaller) {
    this.#engines = engines;
    this.#makeSmaller = makeSmaller;
  }

  /** Where one page can watch this simulator. */
  async ticket(shown: Shown): Promise<Watch> {
    const { port } = await (this.#door ??= this.#open());
    const ticket = crypto.randomUUID() + crypto.randomUUID();
    this.#tickets.set(ticket, shown);
    setTimeout(() => this.#tickets.delete(ticket), TICKET_MS).unref();
    return { address: `ws://127.0.0.1:${port}/${ticket}`, ticket };
  }

  /** What is new for a page that is somewhere else. With its first question it begins to watch. */
  hear(ticket: string, seen: number): Promise<Heard> {
    const page = this.#far.get(ticket) ?? this.#welcome(ticket);
    if (seen > 0) void hear(page, { seen });
    return page.next();
  }

  async say({ ticket, drawing, ...said }: Said): Promise<void> {
    const page = this.#of(ticket);
    page.say(said);
    if (drawing !== undefined) await attempt(page, () => keepDrawing(page, Buffer.from(drawing, "base64")));
  }

  leave(ticket: string): void {
    const page = this.#far.get(ticket);
    if (!page) return;
    this.#far.delete(ticket);
    page.leave();
    void this.#left(page);
  }

  #of(ticket: string): Far {
    const page = this.#far.get(ticket);
    if (!page) throw new Error("This page has left the simulator");
    return page;
  }

  #welcome(ticket: string): Far {
    const shown = this.#take(ticket);
    if (!shown) return this.#of(ticket);
    const page: Far = new Far(
      watcherOf(shown),
      (said) => hear(page, said),
      () => this.leave(ticket),
    );
    this.#far.set(ticket, page);
    void this.#show(page);
    return page;
  }

  /** Lifts what is down, and ends what was begun for the pages. */
  async close(): Promise<void> {
    await Promise.all([...this.#pages].map((page) => this.#left(page)));
    (await this.#door)?.close();
  }

  /** Each lets in one page. */
  #take(ticket: string): Shown | undefined {
    const shown = this.#tickets.get(ticket);
    this.#tickets.delete(ticket);
    return shown;
  }

  #open(): Promise<Door> {
    const door = openDoor(PORTS, (ticket) => {
      const shown = this.#take(ticket);
      return shown && ((socket) => this.#enter(shown, socket));
    });
    // The next one tries again.
    door.catch(() => (this.#door = undefined));
    return door;
  }

  #enter(shown: Shown, socket: WebSocket): void {
    const page: Page = {
      data: watcherOf(shown),
      most: AHEAD,
      send: (news) => socket.send(news),
      sendBinary: (unit) => socket.send(unit),
      close: (code, why) => socket.close(code, why),
    };
    socket.on("message", (message: Buffer, isBinary) => {
      if (isBinary) return void attempt(page, () => keepDrawing(page, message));
      const said = fromText(message.toString());
      if (said) void hear(page, said);
    });
    socket.on("close", () => void this.#left(page));
    void this.#show(page);
  }

  async #left(page: Page): Promise<void> {
    if (!this.#pages.delete(page)) return;
    const { data } = page;
    // Nobody is there to lift the finger, or to stop the recording.
    if (data.down)
      touch(data, "touch" in data.down ? { ...data.down, touch: "end" } : { ...data.down, fingers: "end" });
    for (const usage of data.keys) void data.link?.sure("key", { type: "up", usage });
    for (const side of data.sides.values()) data.link?.say("button", { button: "", phase: "up", ...side });
    data.gone.abort();
    data.more?.();
    if (data.recording) await attempt(page, () => stopRecording(page));
  }

  async #show(page: Page): Promise<void> {
    this.#pages.add(page);
    const { data } = page;
    const { id } = data.shown;
    const { signal } = data.gone;
    let left = () => {};
    try {
      const watching = this.#engines.watch(id);
      // Without a frame the screen is shown by itself.
      const starting = watching.then(({ engine }) => engine);
      // Who waits for it hears of that, but a frame that is kept needs none.
      starting.catch(() => {});
      if (!data.shown.framed)
        void frameOf(id, starting).then(
          (frame) => tell(page, { frame: frame ?? null }),
          (error) => {
            console.error(error);
            tell(page, { frame: null });
          },
        );
      const { engine, leave } = await watching;
      left = leave;
      signal.throwIfAborted();
      data.engine = engine;
      data.link = new Link(`${engine.helper.replace("http", "ws")}/ws`, {
        onDeaf: () => tell(page, { deaf: true }),
        onTurn: (orientation) => tell(page, { orientation }),
        onFold: (pose) => tell(page, { pose }),
        folds: data.shown.folds,
      });
      // serve-sim takes it for upright until it has turned it itself. How a Duo is turned it finds out.
      const turning = data.shown.folds ? Promise.resolve(undefined) : orientationOf(id);
      void turning.then(
        (orientation) => {
          if (orientation !== undefined && orientation !== "portrait" && data.link?.orientation === "portrait")
            data.link.turn(orientation);
        },
        () => {},
      );
      // So that the person knows before they press something. Else the first touch tells.
      void isDeaf(id).then(
        (deaf) => deaf && tell(page, { deaf }),
        () => {},
      );
      if (!(page instanceof Far && (await this.#showSmaller(page, engine)))) {
        const units = new Units();
        for await (const part of await streamOf(engine, signal))
          for (const unit of units.take(part)) {
            // The video itself is there as soon as that, and a phone would pay for both.
            if (unit[0] === UNIT.still && page instanceof Far) continue;
            page.sendBinary(unit);
            if (unit[0] !== UNIT.key && unit[0] !== UNIT.delta) continue;
            if (++data.ahead >= page.most) await new Promise<void>((go) => (data.more = go));
            signal.throwIfAborted();
          }
      }
      page.close(1000);
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      const why = data.engine ? await endOf(id) : messageOf(error);
      if (why === SHUT_DOWN) this.onShutDown?.(id);
      // There is no room for more than 123 bytes, and a letter that is cut becomes three.
      page.close(1011, Buffer.from(why).subarray(0, 120).toString());
    } finally {
      data.link?.close();
      left();
    }
  }

  /** False: that does not work here, and the page gets the video as it is. */
  async #showSmaller(page: Page, engine: Engine): Promise<boolean> {
    const { data } = page;
    for (let tries = TRIES; tries > 0; tries--) {
      const since = performance.now();
      const video = await streamOf(engine, data.gone.signal);
      data.room = page.most;
      data.smaller = this.#makeSmaller(video, {
        longest: data.longest,
        more: data.room,
        onSize: (pixels) => tell(page, { pixels }),
      });
      try {
        for await (const unit of data.smaller.units) page.sendBinary(unit);
        return true;
      } catch (error) {
        if (!(error instanceof SmallerError)) throw error;
        data.gone.signal.throwIfAborted();
        console.error(error);
        if (performance.now() - since > WORKS_MS) tries = TRIES;
      } finally {
        data.smaller = undefined;
      }
    }
    return false;
  }
}

/** Why the screen of one that was shown has ended: what serve-sim leaves behind then says nothing. */
async function endOf(id: string): Promise<string> {
  const all = await simulators().catch(() => []);
  return all.some((one) => one.id === id && one.running) ? "The connection to the simulator broke off" : SHUT_DOWN;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function tell(page: Page, news: ToPage): void {
  if (!page.data.gone.signal.aborted) page.send(JSON.stringify(news));
}

/** What the person asked for: they hear when it does not work. */
async function attempt(page: Page, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    tell(page, { failed: messageOf(error) });
  }
}

/** Answers when what comes next may be done. */
function hear(page: Page, said: FromPage): Promise<unknown> | void {
  const { data } = page;
  const { link } = data;
  if ("longest" in said) {
    data.longest = said.longest;
    data.smaller?.longest(said.longest);
  } else if ("seen" in said) {
    if (data.smaller) {
      // As many more as were seen, and as its room has grown by. When it shrinks there are fewer.
      const more = Math.max(0, said.seen + page.most - data.room);
      data.room += more - said.seen;
      return data.smaller.more(more);
    }
    data.ahead = Math.max(0, data.ahead - said.seen);
    if (data.ahead < page.most) {
      data.more?.();
      data.more = undefined;
    }
  } else if ("touch" in said || "fingers" in said) touch(data, said);
  else if ("key" in said) {
    if (said.key === "down") data.keys.add(said.usage);
    else data.keys.delete(said.usage);
    void link?.sure("key", { type: said.key, usage: said.usage });
  } else if ("side" in said) {
    const { side, page: table, usage } = said;
    if (side === "down") data.sides.set(usage, { page: table, usage });
    else data.sides.delete(usage);
    link?.say("button", { button: "", phase: side, page: table, usage });
  } else if ("turn" in said) link?.turn(said.turn);
  else if ("fold" in said) link?.say("fold", { pose: said.fold });
  else if ("text" in said) return (data.typing = data.typing.then(() => attempt(page, () => write(data, said.text))));
  else if ("keep" in said) void attempt(page, async () => tell(page, { kept: await keep(said.keep) }));
  else
    void attempt(page, async () => {
      // Its last picture is seen a few seconds before it can be used.
      if (!data.engine && !AT_ONCE.has(said.do))
        throw new Error("The simulator is still getting ready. Try again in a moment");
      await deeds[said.do](page);
    });
}

const within = (one: number) => Math.min(1, Math.max(0, one));

function touch(watcher: Watcher, touched: Touch | Fingers): void {
  const { link } = watcher;
  if (!link) return;
  const isOne = "touch" in touched;
  const type = isOne ? touched.touch : touched.fingers;
  const at = isOne
    ? { x: within(touched.x), y: within(touched.y), ...(touched.edge !== 0 && { edge: touched.edge }) }
    : { x1: within(touched.x1), y1: within(touched.y1), x2: within(touched.x2), y2: within(touched.y2) };
  const what = isOne ? "touch" : "fingers";
  // One in each touch says whether it arrived.
  if (type === "end") void link.sure(what, { type, ...at });
  else link.say(what, { type, ...at });
  watcher.down = type === "end" ? undefined : touched;
}

async function write({ link, shown, gone }: Watcher, text: string): Promise<void> {
  if (!link || gone.signal.aborted) return;
  await type(shown.id, link, text);
  if (!keysFor(text)) await sleep(PASTED_MS);
}

const press = ({ data }: Page, ...keys: (keyof typeof KEY)[]) => data.link?.press(...keys.map((key) => KEY[key]));

/** They need no engine. */
const AT_ONCE = new Set<Deed>(["sound", "no-sound", "appearance"]);

const deeds: Record<Deed, (page: Page) => Promise<unknown>> = {
  home: async ({ data }) => data.link?.sure("button", { button: "home" }),
  lock: async ({ data }) => data.link?.sure("button", { button: "lock" }),
  siri: async ({ data }) => {
    // It is held for a while, in which the page may go.
    data.sides.set(SIDE_KEY.usage, SIDE_KEY);
    await data.link?.callSiri();
    data.sides.delete(SIDE_KEY.usage);
  },
  keyboard: async ({ data }) => data.link?.say("keyboard"),
  appearance: ({ data }) => changeAppearance(data.shown.id),
  "select-all": async (page) => press(page, "command", "a"),
  undo: async (page) => press(page, "command", "z"),
  redo: async (page) => press(page, "command", "shift", "z"),
  copy: async (page) => {
    await press(page, "command", "c");
    await sleep(COPIED_MS);
    await takeClipboard(page.data.shown.id);
  },
  paste: async (page) => {
    await giveClipboard(page.data.shown.id);
    await press(page, "command", "v");
  },
  screenshot: async (page) => {
    const { engine, shown } = page.data;
    if (!engine) return;
    const path = newFile("screenshot", shown.name);
    await screenshot(shown.id, path, displayOf(await configOf(engine.helper)));
    tell(page, { captured: "screenshot", path });
  },
  record: async (page) => {
    const { engine } = page.data;
    if (!engine || page.data.recording !== undefined) return;
    page.data.recording = null;
    try {
      page.data.recording = await startRecording(engine);
    } finally {
      page.data.recording ??= undefined;
    }
    tell(page, { recording: true });
    // It went while the recording began.
    if (page.data.gone.signal.aborted) return stopRecording(page);
    // serve-sim ends it by itself then, and says nothing.
    const { recording } = page.data;
    setTimeout(() => {
      if (recording === undefined || page.data.recording !== recording) return;
      tell(page, { failed: "A recording is 30 minutes long at most" });
      void attempt(page, () => stopRecording(page));
    }, FILM_MS).unref();
  },
  "stop-recording": stopRecording,
  elements: async (page) => {
    const { engine, shown } = page.data;
    if (!engine) return;
    const { elements, app } = await lookAt(shown.id, engine.helper);
    tell(page, { elements, app });
  },
  sound,
  "no-sound": async ({ data }) => {
    data.sound?.abort();
    data.sound = undefined;
  },
};

/** Until it is stopped or the page goes away. The page hears when it begins and ends. */
async function sound(page: Page): Promise<void> {
  const { data } = page;
  if (data.sound) return;
  const stop = (data.sound = new AbortController());
  let hasBegun = false;
  try {
    for await (const piece of soundOf(data.shown.id, AbortSignal.any([stop.signal, data.gone.signal]))) {
      if (!hasBegun) tell(page, { sound: true });
      hasBegun = true;
      page.sendBinary(Buffer.concat([Buffer.of(UNIT.sound), piece]));
    }
  } finally {
    // Else it was stopped, and may have been begun anew.
    if (data.sound === stop) {
      data.sound = undefined;
      tell(page, { sound: false });
    }
  }
}

/** The video. Not with `fetch`, which gives up on a screen that rests for five minutes. */
async function streamOf({ helper }: Engine, signal: AbortSignal): Promise<AsyncIterable<Buffer>> {
  const asked = get(`${helper}/stream.avcc`, { signal });
  // Whoever reads it hears of it.
  asked.on("error", () => {});
  const [answer] = (await once(asked, "response")) as [IncomingMessage];
  return answer;
}

/** Gives what stops it. */
async function startRecording({ helper }: Engine): Promise<string> {
  const answer = await fetch(`${helper}/recording/start`, { method: "POST" });
  const { token, error } = (await answer.json().catch(() => ({}))) as { token?: string; error?: string };
  if (answer.ok && token !== undefined) return token;
  throw new Error(error === "already_recording" ? "It is recorded already" : (error ?? "The recording does not start"));
}

async function stopRecording(page: Page): Promise<void> {
  const { engine, recording, shown } = page.data;
  if (!engine || !recording) return;
  page.data.recording = undefined;
  tell(page, { recording: false });
  const film = await fetch(`${engine.helper}/recording/stop?token=${recording}`, { method: "POST" });
  if (!film.ok) throw new Error("The recording was lost");
  const path = newFile("recording", shown.name);
  await writeFile(path, film.body ?? "");
  // Nobody is there to be asked.
  if (page.data.gone.signal.aborted) await keep(path);
  else tell(page, { captured: "recording", path });
}

async function keepDrawing(page: Page, picture: Uint8Array): Promise<void> {
  // From somewhere else it comes as a JPEG, which is much smaller.
  const isJpeg = picture[0] === 0xff && picture[1] === 0xd8;
  const path = newFile("drawing", page.data.shown.name, new Date(), isJpeg ? "jpg" : "png");
  await writeFile(path, picture);
  tell(page, { captured: "drawing", path });
}
