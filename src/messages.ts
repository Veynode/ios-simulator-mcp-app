/** What the page and its server say to each other. */

export type Simulator = { id: string; name: string; system: string; running: boolean; folds: boolean };
/** What the tool `simulator` answers, those that run first. `shown`: the one that the agent or the page used last. */
export type Simulators = { simulators: Simulator[]; shown?: string | undefined; missing?: Missing | undefined };
/** What the tool `open` answers. `watch`: only when the one that is shown runs. */
export type Opened = Simulators & { watch?: Watch | undefined };
/** What this computer has not, without which nothing can be shown. `ask`: what the person can have the agent do. */
export type Missing = { what: string; ask?: string | undefined };
/**
 * What the tools `open` and `watch` answer: where the screen comes from. The ticket is good for one page, and only for a short
 * time: at the address, or else for the tools `hear` and `say`.
 */
export type Watch = { address: string; ticket: string };
/**
 * What the tool `hear` answers: all that has come since the last answer, with the units of the screen in base64. One
 * answer may overtake another, so they are numbered from 1.
 */
export type Heard = { number: number; news: ToPage[]; units: string[]; ended?: string };
/** So many questions `hear` are open at once: with one, a picture would wait until the last answer has gone both ways. */
export const QUESTIONS = 3;
/** What the tool `say` takes, numbered in the same way. `at`: when it was done, in ms. `drawing`: a picture in base64. */
export type Said = { ticket: string; number: number; said: { at: number; said: FromPage }[]; drawing?: string };

export type Orientation = "portrait" | "landscape_left" | "portrait_upside_down" | "landscape_right";
/** How far a Duo is open. */
export const POSES = ["closed", "book", "open"] as const;
export type Pose = (typeof POSES)[number];
export type Box = { x: number; y: number; width: number; height: number };
/** `image`: a `data:` address. */
export type Picture = Box & { image: string };
export type SideKey = Picture & {
  name: string;
  pressed?: string | undefined;
  /** How far it comes out under the pointer, of its own size. */
  out: { x: number; y: number };
  onTop: boolean;
  page: number;
  usage: number;
};
/** The device around the screen, as Xcode draws it. In points, upright. */
export type Frame = {
  width: number;
  height: number;
  body: Picture;
  screen: Box;
  /** What of the screen is seen: its round corners, and not what is under a notch. */
  mask?: string | undefined;
  /** What the cameras cover, at the top of the screen. */
  bar?: Picture | undefined;
  keys: SideKey[];
};

/** Something on the screen as accessibility has it. Its box is from 0 to 1, of the upright picture. */
export type Element = Box & { kind: string; label: string; id?: string; value?: string; disabled?: true };

/** `x` and `y`: from 0 to 1, of the upright picture. `edge`: it began at one, which iOS has gestures for. */
export type Touch = { touch: "begin" | "move" | "end"; x: number; y: number; edge: Edge };
export const EDGE = { none: 0, left: 1, top: 2, bottom: 3, right: 4 } as const;
export type Edge = (typeof EDGE)[keyof typeof EDGE];

/** Two at once, as `Touch` has one. */
export type Fingers = { fingers: "begin" | "move" | "end"; x1: number; y1: number; x2: number; y2: number };

export const DEEDS = [
  "home",
  "lock",
  "siri",
  "keyboard",
  "appearance",
  "copy",
  "paste",
  "select-all",
  "undo",
  "redo",
  "screenshot",
  "record",
  "stop-recording",
  "elements",
  "sound",
  "no-sound",
] as const;
export type Deed = (typeof DEEDS)[number];

/** In a binary message the page sends a PNG: the screen with what the person drew on it. */
export type FromPage =
  | Touch
  | Fingers
  | { key: "down" | "up"; usage: number }
  | { side: "down" | "up"; page: number; usage: number }
  | { turn: Orientation }
  | { fold: Pose }
  | { do: Deed }
  /** Puts what was captured, and is there, where the person finds it. */
  | { keep: string }
  /** Typed on the keyboard of a phone, which has letters and no keys. `\b` takes the last one away. */
  | { text: string }
  /** The page is done with so many pictures more. The server sends only a few ahead of that. */
  | { seen: number }
  /**
   * The longer side of the screen has so many pixels where the page is. One that is somewhere else gets no more, and its
   * pictures are made anew when this changes.
   */
  | { longest: number };

export type ToPage =
  /** Touches do not reach the simulator until it is reconnected. */
  | { deaf: true }
  /** Of the screen itself, when the pictures of it are smaller. */
  | { pixels: { width: number; height: number } }
  /** Null: Xcode has no drawing of it. */
  | { frame: Frame | null }
  | { orientation: Orientation }
  /** Only of one that folds. */
  | { pose: Pose }
  | { recording: boolean }
  /** What the simulator plays comes here. */
  | { sound: boolean }
  /** A drawing, or what the person asked for and has not kept yet. */
  | { captured: "screenshot" | "recording" | "drawing"; path: string }
  /** It is where the person finds it. */
  | { kept: string }
  | { elements: Element[]; app: string }
  | { failed: string };

/**
 * The screen comes in binary messages: one byte for the kind, then the data. `sound`: a piece of Opus, 48 kHz with two
 * channels.
 */
export const UNIT = { description: 1, key: 2, delta: 3, still: 4, sound: 5 } as const;

/**
 * Where the server listens: the first that is free, for there is one server for each program that uses it. The page may
 * connect to these only, and a host may keep a page for longer than its server runs, so they are always the same.
 */
export const PORTS = [47610, 47611, 47612, 47613, 47614, 47615, 47616, 47617];
