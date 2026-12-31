import {
  type Element,
  type Frame,
  type Missing,
  type Opened,
  type Orientation,
  type Simulator,
  type Simulators,
  type ToPage,
  type Watch,
} from "../messages";
import { toast } from "sonner";
import { Aim } from "./aim";
import { Device } from "./device";
import {
  addFilm,
  addPicture,
  call,
  connect,
  keep,
  LateError,
  note,
  notify,
  putInChat,
  takesFilms,
  takesPictures,
} from "./host";
import { Own } from "./own";
import { listen, placeOf } from "./input";
import { describe, Drawing, drawSmall, elementAt, pictureOf } from "./marks";
import { holdAt, typing } from "./typing";
import { Painter } from "./painter";
import { beFar, isFar, type Watching, watch } from "./screen";
import { openPlayer, type Player } from "./sound";
import { type Actions, type Captured, now, set, type State, type Words } from "./store";
import { turned } from "../turn";
import { drawRows } from "./view/rows";

/** What is on the screen is asked again this long after an answer, while something of it is being chosen. */
const LOOK_MS = 700;
/** A connection that was lost is tried again this often, and so long after the last time. */
const TRIES = 10;
const TRY_MS = 1500;
/** With no picture for so long it is tried once more, and then the person hears of it. */
const PICTURE_MS = 20_000;
/** A cold one takes minutes. */
const START_MS = 190_000;
/** At once, but not again so soon after that. */
const QUICK_MS = 5000;
/** What the server says of one that ended as it should. */
const SHUT_DOWN = "The simulator was shut down";
/** What is missing is looked for this often: an installation takes minutes. */
const MISSING_MS = 5000;
/** The first picture waits at most so long for the frame, which would else jump in around it. */
const FRAME_MS = 2500;

/** The size is settled after this. */
const ASK_MS = 300;
/** Of the pictures that are asked for, the longer side: in such steps, and from so many pixels to so many. */
const STEP = 160;
const LEAST = 480;
const MOST = 4096;
/** So many pixels for a point: on a phone, held as it is, nobody sees more of a moving picture. */
const DENSE = 2;

const one = <Kind extends HTMLElement>(selector: string) => document.querySelector<Kind>(selector)!;
const root = document.documentElement;
/** What the person sees and touches of the simulator. */
const canvas = one("#picture");
const painter = new Painter(canvas);
const box = one("#device");
const picked = one("#picked");
const field = one<HTMLTextAreaElement>("#screen textarea");
let watching: Watching | undefined;
let frame: Frame | undefined;
/** It stays the same, and is large for a phone to load again. */
let kept: { id: string; frame: Frame } | undefined;
/** Of the simulator's screen, when its pictures are made smaller for this page. */
let pixels: { width: number; height: number } | undefined;
/** What the simulator plays is heard here. */
let player: Player | undefined;
/** Which attempt to show one this is: an answer to an earlier one is late. */
let attempt = 0;
/** Whose last picture is on the canvas. */
let seen: string | undefined;
/** How often a connection that was lost is still tried. */
let tries = 1;
let triedAt = -Infinity;
/** Only when the person wants to see it: not one that was shut down, because its page is scrolled into sight. */
let mayStart = true;
const own = new Own(keep);
/** While something of the screen is being chosen, one question after the other. */
let looking: ReturnType<typeof setTimeout> | undefined;
let isAsking = false;
let asking: ReturnType<typeof setTimeout> | undefined;
/** The longer side of the screen as it is seen, and of the pictures that the server was asked for. */
let longest: number | undefined;
let asked = 0;
let elements: { all: Element[]; app: string } = { all: [], app: "" };

/** Of the simulator's screen in pixels. */
const sizeNow = () => pixels ?? painter.shown ?? { width: 1, height: 1 };

const send: Watching["send"] = (message) => watching?.send(message);
const act: Actions["act"] = (deed) => send({ do: deed });
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// What is shown

const device = new Device(send, (zoom, scale, seenLongest) => {
  set({ zoom, scale });
  longest = seenLongest;
  clearTimeout(asking);
  asking = setTimeout(askAnew, ASK_MS);
});
const aim = new Aim<Orientation>();
const orientation = () => device.orientation;
const drawing = new Drawing(one<HTMLCanvasElement>("#drawing"), () => painter.shown, orientation);
const dots = document.querySelectorAll<HTMLElement>(".dot");
listen(canvas, [dots[0]!, dots[1]!], send, orientation, () => now().mode === "use");
typing(field, send, () => {
  root.toggleAttribute("data-typing", isTyping());
  set({ isTyping: isTyping() });
});
const isTyping = () => document.activeElement === field;
// It stays while something in the simulator is touched, such as the next field.
canvas.addEventListener("mousedown", (event) => isTyping() && event.preventDefault());

/** Pictures as large as the device is seen here: each pixel more is memory, battery and data of a phone. */
function needed(): number {
  // What is drawn on is given on, as sharp as it is there.
  if (now().mode === "draw") return MOST;
  const { clientWidth, clientHeight } = document.querySelector("main")!;
  // Before the first one is seen: most are twice as high as they are wide.
  const side = longest ?? Math.min(clientHeight, 2 * clientWidth);
  const wanted = Math.ceil((side * Math.min(devicePixelRatio, DENSE)) / STEP) * STEP;
  return Math.min(MOST, Math.max(LEAST, wanted));
}

function askAnew(): void {
  if (!isFar() || !now().isSeen) return;
  const next = needed();
  // Each change costs a whole picture, so a little less is not worth it.
  if (next <= asked && next > asked * 0.75) return;
  asked = next;
  send({ longest: next });
}

/** In place of the device. */
function say(words: Words): void {
  box.hidden = true;
  seen = undefined;
  set({ words, isSeen: false });
}

/** While something is on its way. The last picture of the same simulator stays, but is faint. */
function wait(title: string): void {
  if (seen === undefined || seen !== now().chosen?.id) box.hidden = true;
  box.inert = true;
  set({ words: { kind: "busy", title }, isSeen: false });
}

function stop(): void {
  attempt++;
  watching?.leave();
  watching = undefined;
  aim.forget();
  clearTimeout(looking);
  isAsking = false;
  frame = undefined;
  pixels = undefined;
  silence();
  setMode("use");
  set({ isConnected: false, recording: false, since: undefined, pose: undefined, isDeaf: false });
}

function listenIn(): void {
  if (player) {
    act("no-sound");
    return silence();
  }
  player = openPlayer(isFar(), (why) => {
    act("no-sound");
    silence();
    toast.error(why);
  });
  set({ hears: true });
  act("sound");
}

function silence(): void {
  player?.close();
  player = undefined;
  set({ hears: false });
}

/** Looks which simulators there are, and shows the one that was chosen, or else the first that runs. */
async function show(): Promise<void> {
  stop();
  const mine = attempt;
  if (typeof VideoDecoder === "undefined") {
    return say({ kind: "failed", title: "This browser cannot show the screen", text: "It has no WebCodecs." });
  }
  wait("Connecting…");
  try {
    const told = await call<Opened>("open", {
      id: now().chosen?.id ?? own.id,
      framed: kept?.id,
      longest: (asked = needed()),
    });
    if (mine !== attempt) return;
    const { simulators } = told;
    const chosen = simulators.find(({ id }) => id === told.shown);
    set({ simulators, chosen });
    if (chosen) own.show(chosen.id);
    if (told.missing) return sayMissing(told.missing);
    if (!chosen) {
      const text = "Choose one, and it is started.";
      const isAny = simulators.some(({ running }) => running);
      const title = isAny ? "This tab's simulator is gone" : "No iOS simulator is running";
      return say({ kind: "off", title, text, action: "Look again" });
    }
    if (!chosen.running) {
      if (!mayStart) return say({ kind: "off", title: SHUT_DOWN, action: "Start again" });
      wait(`Starting ${chosen.name}…`);
      await call("start", { id: chosen.id }, START_MS);
      if (mine !== attempt) return;
      const running = { ...chosen, running: true };
      set({ chosen: running, simulators: simulators.map((one) => (one === chosen ? running : one)) });
    }
    const framed = kept?.id === chosen.id;
    const way = told.watch ?? (await call<Watch>("watch", { id: chosen.id, framed, longest: asked }));
    if (mine !== attempt) return;
    canvas.ariaLabel = `The screen of ${chosen.name}`;
    let isSeen = false;
    let isFramed = framed;
    if (framed) frame = kept?.frame;
    let isCovered = true;
    const uncover = () => {
      if (mine !== attempt) return;
      isCovered = false;
      seen = chosen.id;
      device.show(frame, sizeNow());
      box.hidden = false;
      box.inert = false;
      set({ words: undefined, isSeen: true });
    };
    watching = watch(way, painter, {
      onPicture: () => {
        const isFirst = !isSeen;
        isSeen = true;
        tries = 0;
        mayStart = false;
        // It may have been out of sight all the while.
        if (isFirst) see();
        if (isFramed || !isCovered) uncover();
        else if (isFirst) setTimeout(() => isCovered && uncover(), FRAME_MS);
      },
      onNews: (news) => {
        hear(news);
        if (!("frame" in news)) return;
        isFramed = true;
        if (isSeen && isCovered) uncover();
      },
      onSound: (piece) => player?.play(piece),
      onEnd: (why, isLost) => {
        stop();
        if (isSeen) tries = isLost ? TRIES : 0;
        if (isLost && (document.hidden || !isThere)) {
          isAway = true;
          return wait("Connecting…");
        }
        if (isLost) tryAgain(new Error(why));
        else if (why && why !== SHUT_DOWN)
          say({ kind: "failed", title: "The screen is gone", text: why, action: "Start again" });
        else say({ kind: "off", title: SHUT_DOWN, action: "Start again" });
      },
    });
    set({ isConnected: true });
    setTimeout(() => {
      if (mine !== attempt || isSeen) return;
      stop();
      tryAgain(new LateError("No picture comes from the simulator. The computer may be very busy"));
    }, PICTURE_MS);
  } catch (error) {
    if (mine === attempt) tryAgain(error);
  }
}

/** What has to be installed first. It is looked for again and again, and shown once it is there. */
function sayMissing({ what: text, ask }: Missing): void {
  say({ kind: "missing", title: "Something is missing", text, ask, action: ask && "Look again" });
  if (ask !== undefined) lookLater(text);
}

function lookLater(what: string): void {
  const mine = attempt;
  setTimeout(async () => {
    if (mine !== attempt) return;
    const told = await call<Simulators>("simulator").catch(() => undefined);
    if (mine !== attempt) return;
    if (!told || told.missing?.what === what) lookLater(what);
    else void show();
  }, MISSING_MS);
}

const sayFailed = (text: string) =>
  say({ kind: "failed", title: "The simulator cannot be shown", text, action: "Try again" });

/** By itself, while a connection that was there may come back: a phone loses it whenever it sleeps. */
function tryAgain(why: unknown): void {
  // Each time took long already.
  if (why instanceof LateError) tries = Math.min(tries, 1);
  if (tries === 0) return sayFailed(messageOf(why));
  tries--;
  wait("Connecting…");
  const mine = attempt;
  const isQuick = performance.now() - triedAt > QUICK_MS;
  if (isQuick) triedAt = performance.now();
  setTimeout(() => mine === attempt && void show(), isQuick ? 0 : TRY_MS);
}

function hear(news: ToPage): void {
  if ("deaf" in news) set({ isDeaf: true });
  else if ("pixels" in news) {
    ({ pixels } = news);
    if (now().isSeen) device.show(frame, pixels);
  } else if ("frame" in news) {
    frame = news.frame ?? undefined;
    const { chosen } = now();
    if (frame && chosen) kept = { id: chosen.id, frame };
    if (now().isSeen) device.show(frame, sizeNow());
  } else if ("orientation" in news) device.turn(news.orientation);
  else if ("pose" in news) set({ pose: news.pose });
  else if ("recording" in news) {
    const { recording } = news;
    set({ recording, since: recording && isAsked ? Date.now() : undefined });
    isAsked = false;
  } else if ("sound" in news) {
    if (!news.sound) silence();
  } else if ("elements" in news) {
    elements = { all: news.elements, app: news.app };
    canvas.style.cursor = "";
    set({ canPick: true });
    isAsking = false;
    clearTimeout(looking);
    if (now().mode === "pick") looking = setTimeout(look, LOOK_MS);
  } else if ("failed" in news) {
    isAsked = false;
    isAsking = false;
    see();
    toast.error(news.failed);
    if (now().mode === "pick") setMode("use");
  } else if ("kept" in news) toast.success(`Saved in ${news.kept.split("/").at(-2)} on the Mac`);
  else if (news.captured === "drawing")
    tellAgent(`The person drew on a picture of the screen of ${nameOf(now().chosen)}. It is in ${news.path}`);
  else {
    offer(news.captured, news.path);
    // The recording was what kept a page that is out of sight.
    see();
  }
}

function offer(kind: Captured["kind"], path: string): void {
  const small = document.createElement("canvas");
  const { shown } = painter;
  if (shown) drawSmall(small, shown, device.orientation);
  const picture =
    shown && kind === "screenshot" && takesPictures() ? pictureOf([shown], device.orientation, isFar()) : undefined;
  // Whoever adds it to the chat hears of it.
  picture?.catch(() => {});
  set({ captured: { kind, path, of: nameOf(now().chosen), small: small.toDataURL(), picture } });
}

const nameOf = (simulator: Simulator | undefined) =>
  simulator ? `the iOS simulator ${simulator.name} (${simulator.system}, ${simulator.id})` : "the iOS simulator";

const tellAgent = (text: string): void => add(note(text));

function add(adding: Promise<unknown>): void {
  adding.then(
    () => toast.success("Added to the chat"),
    (error) => toast.error(messageOf(error)),
  );
}

// What the rows around it do

/** The person began to record here, so that it is known since when. */
let isAsked = false;

const actions: Actions = {
  act,
  choose(simulator) {
    const { chosen, isConnected } = now();
    own.choose(simulator.id);
    if (simulator.id === chosen?.id && isConnected) return;
    set({ chosen: simulator });
    mayStart = true;
    void show();
  },
  refresh() {
    call<Simulators>("simulator").then(
      ({ simulators }) => set({ simulators }),
      () => {},
    );
  },
  look() {
    tries = 1;
    mayStart = true;
    void show();
  },
  ask(prompt) {
    putInChat(prompt).then(toast.success, (error) => toast.error(messageOf(error)));
  },
  reconnect: () => void reconnect(),
  rotate: (by) => send({ turn: aim.next(device.orientation, (from) => turned(from, by)) }),
  fold: (pose) => send({ fold: pose }),
  listen: listenIn,
  record() {
    isAsked = !now().recording;
    act(isAsked ? "record" : "stop-recording");
  },
  zoom: (zoom) => device.set(zoom),
  frame() {
    device.frame(!device.framed, sizeNow());
    set({ framed: device.framed });
  },
  type: () => (isTyping() ? field.blur() : field.focus({ preventScroll: true })),
  mode: setMode,
  undo: () => drawing.undo(),
  clear: () => drawing.clear(),
  giveDrawing: () => void giveDrawing(),
  give() {
    const { captured } = now();
    set({ captured: undefined });
    if (captured?.picture) add(captured.picture.then(addPicture));
    else if (captured) {
      const { kind, of, path } = captured;
      const tell = () => note(`The person made a ${kind} of ${of}. It is in ${path}`);
      // Where the chat refuses it, the agent hears at least where it is.
      add(kind === "recording" && takesFilms() ? addFilm(path).catch(tell) : tell());
    }
  },
  keep() {
    if (!watching) return void toast.error("The simulator is not connected");
    const { captured } = now();
    set({ captured: undefined });
    if (captured) send({ keep: captured.path });
  },
  drop: () => set({ captured: undefined }),
};
drawRows(actions);

function setMode(mode: State["mode"]): void {
  if (now().mode === "draw") drawing.close();
  set({ mode, canPick: false });
  if (mode !== "use") field.blur();
  pick(undefined);
  // The first answer may take seconds, on an iPad that has only just started.
  canvas.style.cursor = mode === "pick" ? "progress" : "";
  elements = { all: [], app: "" };
  askAnew();
  if (mode === "draw") drawing.open();
  if (mode === "pick") look();
}

function look(): void {
  clearTimeout(looking);
  if (now().mode !== "pick" || isAsking) return;
  isAsking = true;
  act("elements");
}

async function giveDrawing(): Promise<void> {
  if (now().mode !== "draw") return;
  if (drawing.isEmpty) return void toast.info("Draw something first");
  // The mode ends at once: a second press would give it again, and another device may be shown before it is made.
  const to = watching;
  const picture = drawing.picture(isFar());
  setMode("use");
  if (takesPictures()) add(picture.then(addPicture));
  else to?.send(await picture);
}

/** Marks an element, and says what it is. */
function pick(element: Element | undefined): void {
  const label = one("#label");
  picked.hidden = !element;
  label.hidden = !element;
  if (!element) return;
  const { x, y, width, height } = element;
  const percent = (part: number) => `${part * 100}%`;
  Object.assign(picked.style, { left: percent(x), top: percent(y), width: percent(width), height: percent(height) });
  label.textContent = element.label || element.kind;
  const box = picked.getBoundingClientRect();
  const room = one("#room").getBoundingClientRect();
  const above = box.top - room.top - label.offsetHeight - 2;
  label.style.top = `${above > 0 ? above : box.bottom - room.top + 2}px`;
  label.style.left = `${Math.max(0, Math.min(box.left - room.left, room.width - label.offsetWidth))}px`;
}
canvas.addEventListener("pointermove", (event) => {
  if (now().mode === "pick") pick(elementAt(elements.all, placeOf(canvas, event, orientation())));
});
canvas.addEventListener("pointerleave", () => pick(undefined));
canvas.addEventListener("click", (event) => {
  if (now().mode !== "pick") return;
  const element = elementAt(elements.all, placeOf(canvas, event, orientation()));
  if (!element) return;
  const app = elements.app && ` in the app ${elements.app}`;
  tellAgent(`The person chose this${app} on the screen of ${nameOf(now().chosen)}: ${describe(element)}`);
  setMode("use");
});
const OPEN_MENU =
  ":is([data-slot$=-menu-content], [data-slot=menubar-content], [data-slot=combobox-content])[data-open]";
addEventListener(
  "keydown",
  (event: KeyboardEvent) => {
    // An open menu is closed first.
    if (event.key !== "Escape" || now().mode === "use" || document.querySelector(OPEN_MENU)) return;
    event.stopPropagation();
    setMode("use");
  },
  { capture: true },
);

async function reconnect(): Promise<void> {
  const id = now().chosen?.id;
  stop();
  const mine = attempt;
  wait("Reconnecting touch…");
  try {
    await call("reconnect", { id }, START_MS);
    if (mine === attempt) await show();
  } catch (error) {
    if (mine === attempt) sayFailed(messageOf(error));
  }
}

// The host

/** Out of sight for so long it stops, and the simulator's screen is no work for the computer then. */
const AWAY_MS = 1000;
let leaving: ReturnType<typeof setTimeout> | undefined;
let isAway = false;
let isThere = true;
/** Veynode says when it lays another page over this one: a browser goes on drawing it there. */
let isShown = true;
const see = () => {
  clearTimeout(leaving);
  // On a phone somebody's data would go on being used. Elsewhere a window may only be covered by another.
  if (!isThere || (document.hidden && isFar())) {
    leaving = setTimeout(() => {
      // What is being recorded goes on, though nobody looks.
      if (now().recording) return watching?.rest(true);
      isAway = true;
      stop();
    }, AWAY_MS);
    return;
  }
  // Under another page of a phone only the pictures wait, and it goes on with the newest. All else goes on, and what was
  // away connects there already. On this computer the pictures would come late, each of them.
  watching?.rest(!isShown && isFar());
  if (!isAway) return;
  isAway = false;
  // On a phone the connection of whoever shows this is made anew at the same time.
  tries = TRIES;
  void ready.then(show);
};
new IntersectionObserver((looks) => {
  isThere = looks.at(-1)!.isIntersecting;
  see();
}).observe(document.body);
document.addEventListener("visibilitychange", see);
addEventListener("online", () => {
  if (!isFar() || document.hidden || !isThere || now().words?.kind !== "failed") return;
  tries = TRIES;
  void show();
});

function showTheme(theme: State["theme"]): void {
  root.classList.toggle("dark", theme === "dark");
  set({ theme });
}
// Until the host says which, and if it never does.
const isDark = matchMedia("(prefers-color-scheme: dark)");
const followSystem = () => showTheme(isDark.matches ? "dark" : "light");
followSystem();
isDark.addEventListener("change", followSystem);

type Context = {
  "veynode/field-middle"?: number;
  "veynode/shown"?: boolean;
  theme?: string;
  displayMode?: string;
  platform?: string;
  styles?: { variables?: Record<string, string> };
  safeAreaInsets?: Record<string, number>;
};
const ready = connect({
  onContext: ({ theme, platform, displayMode, styles, safeAreaInsets, ...own }: Context) => {
    const { "veynode/field-middle": middle, "veynode/shown": shown } = own;
    if (middle !== undefined) holdAt(middle);
    if (shown !== undefined) {
      isShown = shown;
      see();
    }
    if (platform === "mobile") beFar();
    if (theme) root.style.colorScheme = theme;
    if (theme === "light" || theme === "dark") {
      isDark.removeEventListener("change", followSystem);
      showTheme(theme);
    }
    for (const [name, value] of Object.entries(styles?.variables ?? {})) root.style.setProperty(name, value);
    if (safeAreaInsets?.bottom !== undefined) root.style.setProperty("--bottom", `${safeAreaInsets.bottom}px`);
    if (displayMode !== undefined) {
      root.toggleAttribute("data-inline", displayMode === "inline");
      set({ isInline: displayMode === "inline" });
    }
  },
  onKept: (state) => {
    own.restore(state);
    // It may be off by now, and opening a tab anew is no reason to start one more.
    if (own.id !== undefined) mayStart = false;
  },
  onResult: (result) => {
    if (!own.brought(result) || now().chosen?.id === own.id) return;
    // A host says it again when the page loads anew, long after: the call has started what it was to start.
    mayStart = false;
    set({ chosen: undefined });
    void show();
  },
  onEnd: stop,
});
// Not once it is seen: a browser may say so only seconds later.
void ready.then(() => {
  if (root.hasAttribute("data-inline")) notify("ui/notifications/size-changed", { height: root.offsetHeight });
  return show();
});
