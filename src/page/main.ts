import {
  type Deed,
  type Element,
  type Frame,
  type Missing,
  type Orientation,
  type Pose,
  POSES,
  type Simulator,
  type Simulators,
  type ToPage,
  type Watch,
} from "../messages";
import { Device, type Zoom } from "./device";
import { call, connect, note, notify, putInChat } from "./host";
import { type Icon, icon } from "./icons";
import { listen, placeOf } from "./input";
import { describe, Drawing, drawSmall, elementAt } from "./marks";
import { type Item, menu } from "./menu";
import { holdAt, typing } from "./typing";
import { isFar, type Watching, watch } from "./screen";
import { canHear, openPlayer, type Player } from "./sound";
import { turned } from "../turn";

const TOAST_MS = 4000;
/** What is on the screen is asked again this long after an answer, while something of it is being chosen. */
const LOOK_MS = 700;
/** A connection that was lost is tried again this often, and so long after the last time. */
const TRIES = 10;
const TRY_MS = 1500;
/** What is missing is looked for this often: an installation takes minutes. */
const MISSING_MS = 5000;
/** The first picture waits at most so long for the frame, which would else jump in around it. */
const FRAME_MS = 2500;

const one = <Kind extends HTMLElement>(selector: string) => document.querySelector<Kind>(selector)!;
const root = document.documentElement;
const canvas = one<HTMLCanvasElement>("#screen canvas");
const words = one("#words");
const again = one<HTMLButtonElement>("#again");
/** Has the agent do something about it. */
const help = one<HTMLButtonElement>("#help");
const choice = one<HTMLButtonElement>("#choice");
const reconnect = one<HTMLButtonElement>("#deaf button");
const picked = one("#picked");
const field = one<HTMLTextAreaElement>("#screen textarea");
/** Fingers and no pointer: such a device has a keyboard on its screen only. */
const isTouched = matchMedia("(pointer: coarse)").matches;

let simulators: Simulator[] = [];
/** The one that is shown, or is to be. */
let chosen: Simulator | undefined;
let watching: Watching | undefined;
let frame: Frame | undefined;
let recording = false;
/** What the simulator plays is heard here. */
let player: Player | undefined;
/** Of one that folds. */
let pose: Pose | undefined;
/** Which attempt to show one this is: an answer to an earlier one is late. */
let attempt = 0;
/** Whose last picture is on the canvas. */
let seen: string | undefined;
/** How often a connection that was lost is still tried. */
let tries = 0;
/** What a press on the screen does. */
let mode: "use" | "pick" | "draw" = "use";
let elements: { all: Element[]; app: string } = { all: [], app: "" };

const send: Watching["send"] = (message) => watching?.send(message);
const act = (deed: Deed) => send({ do: deed });
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// What is shown

const device = new Device(send, showZoom);
const orientation = () => device.orientation;
const drawing = new Drawing(one<HTMLCanvasElement>("#drawing"), canvas, orientation);
const dots = document.querySelectorAll<HTMLElement>(".dot");
listen(canvas, [dots[0]!, dots[1]!], send, orientation, () => mode === "use");
typing(field, send, () => {
  root.toggleAttribute("data-typing", isTyping());
  showTools();
});
const isTyping = () => document.activeElement === field;
// It stays while something in the simulator is touched, such as the next field.
canvas.addEventListener("mousedown", (event) => isTyping() && event.preventDefault());

/** In place of the device. `action`: what the person can do about it. */
function say(text: string, action?: string): void {
  one("#device").hidden = true;
  seen = undefined;
  tell(text, action);
}

/** While something is on its way. The last picture of the same simulator stays, but is faint. */
function wait(text: string): void {
  if (seen === undefined || seen !== chosen?.id) say(text);
  one("#device").inert = true;
  tell(text);
  one("#busy").hidden = false;
  showTools();
}

function tell(text: string, action?: string): void {
  words.hidden = false;
  one("#busy").hidden = true;
  one("#words p").textContent = text;
  again.hidden = action === undefined;
  again.textContent = action ?? "";
  help.hidden = true;
  showTools();
}

let toasting: ReturnType<typeof setTimeout> | undefined;
function toast(text: string): void {
  const box = one("#toast");
  box.textContent = text;
  box.classList.add("on");
  clearTimeout(toasting);
  toasting = setTimeout(() => box.classList.remove("on"), TOAST_MS);
}

function stop(): void {
  attempt++;
  watching?.leave();
  watching = undefined;
  frame = undefined;
  recording = false;
  silence();
  pose = undefined;
  setMode("use");
  one("#deaf").hidden = true;
}

function listenIn(): void {
  if (player) {
    act("no-sound");
    return silence();
  }
  player = openPlayer((why) => {
    act("no-sound");
    silence();
    toast(why);
  });
  act("sound");
}

function silence(): void {
  player?.close();
  player = undefined;
}

/** Looks which simulators there are, and shows the one that was chosen, or else the first that runs. */
async function show(): Promise<void> {
  stop();
  const mine = attempt;
  if (typeof VideoDecoder === "undefined") return say("This browser cannot show the screen: it has no WebCodecs");
  wait("Connecting…");
  try {
    const told = await call<Simulators>("simulator");
    if (mine !== attempt) return;
    ({ simulators } = told);
    const wanted = chosen?.id ?? told.shown;
    chosen = simulators.find(({ id }) => id === wanted) ?? simulators.find(({ running }) => running);
    showChoice();
    if (told.missing) return sayMissing(told.missing);
    if (!chosen) return say("No iOS simulator is running. Choose one above to start it.", "Look again");
    if (!chosen.running) {
      wait(`Starting ${chosen.name}…`);
      await call("start", { id: chosen.id });
      if (mine !== attempt) return;
      chosen.running = true;
    }
    const way = await call<Watch>("watch", { id: chosen.id });
    if (mine !== attempt) return;
    canvas.ariaLabel = `The screen of ${chosen.name}`;
    let isSeen = false;
    let isFramed = false;
    let isCovered = true;
    const uncover = () => {
      if (mine !== attempt) return;
      isCovered = false;
      seen = chosen?.id;
      device.show(frame, canvas);
      one("#device").hidden = false;
      one("#device").inert = false;
      words.hidden = true;
      showTools();
    };
    watching = watch(way, canvas, {
      onPicture: () => {
        const isFirst = !isSeen;
        isSeen = true;
        tries = 0;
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
        if (isLost) tryAgain(why);
        else say(why || "The simulator was shut down", "Start again");
      },
    });
  } catch (error) {
    if (mine === attempt) tryAgain(messageOf(error));
  }
}

/** What has to be installed first. It is looked for again and again, and shown once it is there. */
function sayMissing({ what, ask: prompt }: Missing): void {
  say(what, prompt === undefined ? undefined : "Look again");
  help.hidden = prompt === undefined;
  help.onclick = () => {
    putInChat(prompt!).then(toast, (error) => toast(messageOf(error)));
  };
  if (prompt !== undefined) lookLater(what);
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

/** By itself, while a connection that was there may come back: a phone loses it whenever it sleeps. */
function tryAgain(why: string): void {
  if (tries === 0) return say(why, "Try again");
  tries--;
  wait("Connecting…");
  const mine = attempt;
  setTimeout(() => mine === attempt && void show(), TRY_MS);
}

function hear(news: ToPage): void {
  if ("deaf" in news) one("#deaf").hidden = false;
  else if ("frame" in news) {
    frame = news.frame ?? undefined;
    if (!one("#device").hidden && !one("#device").inert) device.show(frame, canvas);
  } else if ("orientation" in news) device.turn(news.orientation);
  else if ("pose" in news) ({ pose } = news);
  else if ("recording" in news) {
    ({ recording } = news);
    showTools();
  } else if ("sound" in news) {
    if (!news.sound) silence();
  } else if ("elements" in news) {
    elements = { all: news.elements, app: news.app };
    canvas.style.cursor = "";
    if (mode === "pick") setTimeout(look, LOOK_MS);
  } else if ("failed" in news) {
    toast(news.failed);
    if (mode === "pick") setMode("use");
  } else if ("kept" in news) toast(`Saved in ${news.kept.split("/").at(-2)} on the Mac`);
  else if (news.captured === "drawing")
    tellAgent(`The person drew on a picture of the screen of ${nameOf(chosen)}. It is in ${news.path}`);
  else offer(news.captured, news.path);
}

/** What was captured, for the person to say where it is to go. */
let captured: { kind: "screenshot" | "recording"; path: string; of: string } | undefined;
function offer(kind: "screenshot" | "recording", path: string): void {
  captured = { kind, path, of: nameOf(chosen) };
  one("#captured p").textContent = kind === "screenshot" ? "Screenshot" : "Recording";
  drawSmall(one<HTMLCanvasElement>("#captured canvas"), canvas, device.orientation);
  one("#captured").hidden = false;
}

function taken(): typeof captured {
  const it = captured;
  captured = undefined;
  one("#captured").hidden = true;
  return it;
}
one("#drop").append(icon("close"));
one("#drop").addEventListener("click", taken);
one("#keep").addEventListener("click", () => {
  if (!watching) return toast("The simulator is not connected");
  const it = taken();
  if (it) send({ keep: it.path });
});
one("#give").addEventListener("click", () => {
  const it = taken();
  if (it) tellAgent(`The person made a ${it.kind} of ${it.of}. It is in ${it.path}`);
});

const nameOf = (simulator: Simulator | undefined) =>
  simulator ? `the iOS simulator ${simulator.name} (${simulator.system}, ${simulator.id})` : "the iOS simulator";

function tellAgent(text: string): void {
  note(text).then(
    () => toast("Added to the chat"),
    (error) => toast(messageOf(error)),
  );
}

// The rows above

function choose(simulator: Simulator): void {
  if (simulator.id === chosen?.id && watching) return;
  chosen = simulator;
  void show();
}

function showChoice(): void {
  const name = document.createElement("span");
  name.textContent = chosen?.name ?? "Choose a simulator";
  const system = document.createElement("small");
  system.textContent = chosen?.system ?? "";
  choice.replaceChildren(name, ...(chosen ? [system] : []), icon("chevron", "chevron"));
}

function turn(to: Orientation): void {
  send({ turn: to });
}

const row = (label: string, run: () => void, more: Partial<Exclude<Item, "line">> = {}): Item => ({
  label,
  run,
  disabled: !watching,
  ...more,
});
const POSE = { closed: "Closed", book: "Half open", open: "Open" };
const rowOfPose = (one: Pose) => row(POSE[one], () => send({ fold: one }), { checked: pose === one });
const menus: Record<string, () => Item[]> = {
  Edit: () => [
    row("Undo", () => act("undo")),
    row("Redo", () => act("redo")),
    "line",
    row("Copy", () => act("copy")),
    row("Paste", () => act("paste")),
    row("Select all", () => act("select-all")),
  ],
  Device: () => [
    row("Home", () => act("home")),
    row("Lock", () => act("lock")),
    row("Siri", () => act("siri")),
    "line",
    row("Rotate left", () => turn(turned(device.orientation, -1))),
    row("Rotate right", () => turn(turned(device.orientation, 1))),
    ...(chosen?.folds ? ["line" as const, ...POSES.map(rowOfPose)] : []),
    "line",
    row("Light or dark", () => act("appearance")),
    row("On-screen keyboard", () => act("keyboard")),
    "line",
    ...(canHear() ? [row("Sound", listenIn, { checked: player !== undefined }), "line" as const] : []),
    row("Take a screenshot", () => act("screenshot")),
    row(recording ? "Stop recording" : "Record the screen", record),
  ],
  View: () => [
    row("Zoom in", () => device.set("in")),
    row("Zoom out", () => device.set("out")),
    row("Fit", () => device.set("fit"), { checked: device.zoom === "fit" }),
    row("Actual size", () => device.set(1), { checked: device.zoom === 1 }),
    "line",
    row("Device frame", () => device.frame(!device.framed, canvas), { checked: device.framed }),
  ],
};
for (const [name, items] of Object.entries(menus)) {
  const button = document.createElement("button");
  button.type = "button";
  button.append(name, icon("chevron", "chevron"));
  one("#menus").append(button);
  menu(button, items);
}
showChoice();
menu(choice, () =>
  simulators.map((simulator) => ({
    label: simulator.name,
    hint: simulator.running ? simulator.system : `${simulator.system}, off`,
    checked: simulator.id === chosen?.id,
    run: () => choose(simulator),
  })),
);

function toolOf(name: Icon, label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.title = label;
  button.ariaLabel = label;
  button.append(icon(name));
  button.addEventListener("click", run);
  return button;
}

const zooms = {
  out: toolOf("out", "Zoom out", () => device.set("out")),
  fit: toolOf("fit", "Fit", () => device.set("fit")),
  actual: toolOf("actual", "Actual size", () => device.set(1)),
  in: toolOf("in", "Zoom in", () => device.set("in")),
};
one("#zoom").append(...Object.values(zooms));
function showZoom(zoom: Zoom, scale: number): void {
  zooms.fit.ariaPressed = String(zoom === "fit");
  zooms.actual.ariaPressed = String(zoom === 1);
  zooms.fit.title = `Fit (${Math.round(scale * 100)}%)`;
}
showZoom("fit", 1);

// The row below

function record(): void {
  act(recording ? "stop-recording" : "record");
}

function wordy(label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "words";
  button.append(label);
  button.addEventListener("click", run);
  return button;
}

const film = toolOf("video", "Record the screen", record);
const pointer = toolOf("pointer", "Choose something on the screen for the chat", () =>
  setMode(mode === "pick" ? "use" : "pick"),
);
const keys = toolOf("keyboard", "Type", () => (isTyping() ? field.blur() : field.focus({ preventScroll: true })));
// Else the press would take the focus first.
keys.addEventListener("mousedown", (event) => event.preventDefault());
/** They stay the same buttons, so that they keep the focus and can change softly. */
const tools = {
  use: [
    toolOf("home", "Home", () => act("home")),
    ...(isTouched ? [keys] : []),
    toolOf("turn", "Rotate", () => turn(turned(device.orientation, 1))),
    toolOf("camera", "Take a screenshot", () => act("screenshot")),
    film,
    pointer,
    toolOf("pencil", "Draw on the screen for the chat", () => setMode("draw")),
  ],
  draw: [
    toolOf("undo", "Undo", () => drawing.undo()),
    toolOf("clear", "Clear", () => drawing.clear()),
    wordy("Cancel", () => setMode("use")),
    wordy("Add to the chat", () => void giveDrawing()),
  ],
};
one("#tools").append(...tools.use, ...tools.draw);

function showTools(): void {
  const isOff = one("#device").hidden === true || one("#device").inert;
  for (const tool of tools.use) tool.hidden = mode === "draw";
  for (const tool of tools.draw) tool.hidden = mode !== "draw";
  for (const tool of [...tools.use, ...tools.draw]) tool.disabled = isOff;
  pointer.ariaPressed = String(mode === "pick");
  keys.ariaPressed = String(isTyping());
  if (film.classList.contains("on") === recording) return;
  film.classList.toggle("on", recording);
  film.title = film.ariaLabel = recording ? "Stop recording" : "Record the screen";
  film.replaceChildren(icon(recording ? "stop" : "video"));
}

function setMode(next: typeof mode): void {
  if (mode === "draw") drawing.close();
  mode = next;
  if (mode !== "use") field.blur();
  pick(undefined);
  // The first answer may take seconds, on an iPad that has only just started.
  canvas.style.cursor = mode === "pick" ? "progress" : "";
  elements = { all: [], app: "" };
  if (mode === "draw") drawing.open();
  if (mode === "pick") look();
  showTools();
}

function look(): void {
  if (mode === "pick") act("elements");
}

async function giveDrawing(): Promise<void> {
  if (drawing.isEmpty) return toast("Draw something first");
  send(await drawing.picture());
  setMode("use");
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
  if (mode === "pick") pick(elementAt(elements.all, placeOf(canvas, event, orientation())));
});
canvas.addEventListener("pointerleave", () => pick(undefined));
canvas.addEventListener("click", (event) => {
  if (mode !== "pick") return;
  const element = elementAt(elements.all, placeOf(canvas, event, orientation()));
  if (!element) return;
  const app = elements.app && ` in the app ${elements.app}`;
  tellAgent(`The person chose this${app} on the screen of ${nameOf(chosen)}: ${describe(element)}`);
  setMode("use");
});
addEventListener(
  "keydown",
  (event: KeyboardEvent) => {
    // An open menu is closed first.
    if (event.key !== "Escape" || mode === "use" || document.querySelector(":popover-open")) return;
    event.stopPropagation();
    setMode("use");
  },
  { capture: true },
);

again.addEventListener("click", () => {
  tries = 0;
  void show();
});
reconnect.addEventListener("click", async () => {
  const id = chosen?.id;
  stop();
  const mine = attempt;
  wait("Reconnecting touch…");
  try {
    await call("reconnect", { id });
    if (mine === attempt) await show();
  } catch (error) {
    if (mine === attempt) say(messageOf(error), "Try again");
  }
});

// The host

/** Out of sight for so long it stops, and the simulator's screen is no work for the computer then. */
const AWAY_MS = 1000;
let leaving: ReturnType<typeof setTimeout> | undefined;
let isAway = false;
let isThere = true;
const see = () => {
  clearTimeout(leaving);
  // On a phone somebody's data would go on being used. Elsewhere a window may only be covered by another.
  if (!isThere || (document.hidden && isFar())) {
    leaving = setTimeout(() => {
      // What is being recorded goes on, though nobody looks.
      if (recording) return;
      isAway = true;
      stop();
    }, AWAY_MS);
  } else if (isAway) {
    isAway = false;
    void ready.then(show);
  }
};
new IntersectionObserver((looks) => {
  isThere = looks.at(-1)!.isIntersecting;
  see();
}).observe(document.body);
document.addEventListener("visibilitychange", see);

type Context = {
  "veynode/field-middle"?: number;
  theme?: string;
  displayMode?: string;
  styles?: { variables?: Record<string, string> };
  safeAreaInsets?: Record<string, number>;
};
const ready = connect({
  onContext: ({ theme, displayMode, styles, safeAreaInsets, "veynode/field-middle": middle }: Context) => {
    if (middle !== undefined) holdAt(middle);
    if (theme) {
      root.style.colorScheme = theme;
      root.dataset.theme = theme;
    }
    for (const [name, value] of Object.entries(styles?.variables ?? {})) root.style.setProperty(name, value);
    if (safeAreaInsets?.bottom !== undefined) root.style.setProperty("--bottom", `${safeAreaInsets.bottom}px`);
    if (displayMode !== undefined) root.toggleAttribute("data-inline", displayMode === "inline");
  },
  onEnd: stop,
});
// Not once it is seen: a browser may say so only seconds later.
void ready.then(() => {
  if (root.hasAttribute("data-inline")) notify("ui/notifications/size-changed", { height: root.offsetHeight });
  return show();
});
