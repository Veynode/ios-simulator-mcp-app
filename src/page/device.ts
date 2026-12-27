import type { FromPage, Frame, Orientation, SideKey } from "../messages";
import { angleOf } from "../turn";
import { drawCase } from "./case";

const one = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const main = one("main");
const room = one("#room");
const device = one("#device");
const body = one("#body");
const screen = one("#screen");

/** So much is left free around the device. */
const MARGIN = 12;
/** So long it takes to turn or to grow: about as long as iOS needs to turn what is on the screen. */
const MOVE = { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
/** Its size is settled after this, and then it is drawn as sharp as it is seen. */
const SETTLED_MS = 300;
const isCalm = matchMedia("(prefers-reduced-motion: reduce)");
/** Xcode's drawings come with so many pixels for a point. */
const SHARPEST = 3;
/** The sizes that the magnifying glasses go through: 1 is as many points as the device has. */
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];
const KEYS: Record<string, string> = {
  action: "Action button",
  "volume-up": "Volume up",
  "volume-down": "Volume down",
  power: "Side button",
  home: "Home button",
};

export type Zoom = "fit" | number;

/** The device on the page: its frame, its size and its turn. */
export class Device {
  readonly #send: (message: FromPage) => void;
  /** `longest`: of the screen, its longer side as it is seen. */
  readonly #onZoom: (zoom: Zoom, scale: number, longest: number) => void;
  #frame: Frame | undefined;
  #size = { width: 1, height: 1 };
  #scale = 1;
  #longest = 0;
  #shown: unknown[] = [];
  /** As sharp as it was drawn, in pixels for a point, and what draws it anew. */
  #sharp = 0;
  #settling: ReturnType<typeof setTimeout> | undefined;
  zoom: Zoom = "fit";
  /** Without its frame there is only the screen. */
  framed = true;
  orientation: Orientation = "portrait";

  constructor(send: (message: FromPage) => void, onZoom: (zoom: Zoom, scale: number, longest: number) => void) {
    this.#send = send;
    this.#onZoom = onZoom;
    new ResizeObserver(() => this.#fit()).observe(main);
  }

  /** `pixels`: of the simulator's screen. */
  show(frame: Frame | undefined, pixels: { width: number; height: number }): void {
    const shown = [frame, this.framed, pixels.width, pixels.height];
    // The picture has only become sharper.
    if (shown.every((one, i) => one === this.#shown[i])) return this.#fit();
    this.#shown = shown;
    this.#move(() => this.#show(frame, pixels));
  }

  #show(frame: Frame | undefined, pixels: { width: number; height: number }): void {
    this.#frame = frame;
    // Xcode has a drawing of the Duo when it is closed, and none of its other screen.
    const isOther = frame !== undefined && !isOf(frame.screen, pixels);
    const shape = isOther ? undefined : frame;
    const drawn = this.framed ? shape : undefined;
    // An iPad has two pixels for a point, and what else is this wide has three.
    const points = pixels.width > 1400 && !isOther ? 2 : 3;
    const box = shape?.screen ?? { width: pixels.width / points, height: pixels.height / points };
    this.#size = drawn ?? box;
    this.#longest = Math.max(box.width, box.height);
    place(screen, { width: box.width, height: box.height, x: drawn?.screen.x ?? 0, y: drawn?.screen.y ?? 0 });
    screen.style.borderRadius = `${Math.round(box.width / 9)}px`;
    device.style.width = `${this.#size.width}px`;
    device.style.height = `${this.#size.height}px`;
    for (const old of device.querySelectorAll(".key")) old.remove();
    body.replaceChildren();
    this.#sharp = 0;
    for (const key of drawn?.keys ?? []) (key.onTop ? body : screen)[key.onTop ? "after" : "before"](this.#key(key));
    this.#fit();
    this.#sharpen();
  }

  /** Each pixel more than are seen would only be memory, which a phone has little of. */
  #sharpen(): void {
    const frame = this.#frame;
    if (!frame || !this.framed || this.#size !== frame) return;
    const sharp = Math.min(SHARPEST, Math.ceil(this.#scale * devicePixelRatio * 4) / 4);
    if (sharp <= this.#sharp && sharp > this.#sharp * 0.75) return;
    this.#sharp = sharp;
    void drawCase(frame, sharp).then(
      // Another one may have been asked for meanwhile.
      ({ picture, corners }) => {
        if (frame !== this.#frame || sharp !== this.#sharp) return;
        body.replaceChildren(picture);
        if (corners) screen.style.borderRadius = corners.map((radius) => `${radius}px`).join(" ");
      },
      () => {},
    );
  }

  turn(orientation: Orientation): void {
    if (orientation === this.orientation) return;
    const from = angleOf(this.orientation);
    this.orientation = orientation;
    // The short way round, also from the last quarter to the first.
    const way = ((angleOf(orientation) - from + 540) % 360) - 180;
    this.#move(() => {
      device.style.rotate = `${Number.parseFloat(device.style.rotate || "0") + way}deg`;
      this.#fit();
    });
  }

  set(zoom: Zoom | "in" | "out"): void {
    if (zoom === "in") this.zoom = STEPS.find((step) => step > this.#scale + 0.01) ?? STEPS.at(-1)!;
    else if (zoom === "out") this.zoom = STEPS.findLast((step) => step < this.#scale - 0.01) ?? STEPS[0]!;
    else this.zoom = zoom;
    this.#move(() => this.#fit());
  }

  frame(framed: boolean, pixels: { width: number; height: number }): void {
    this.framed = framed;
    this.show(this.#frame, pixels);
  }

  /** From how it is seen now, also in the middle of another move. What is in the middle of the view stays there. */
  #move(change: () => void): void {
    if (device.hidden) return change();
    const { scale, rotate } = getComputedStyle(device);
    const view = middleOf(main);
    const before = middleOf(device);
    for (const move of device.getAnimations()) if (move.id === "move") move.cancel();
    change();
    const grown = this.#scale / Number.parseFloat(scale);
    const now = middleOf(device);
    main.scrollBy({
      left: now.x - view.x + (view.x - before.x) * grown,
      top: now.y - view.y + (view.y - before.y) * grown,
      behavior: "instant",
    });
    if (isCalm.matches) return;
    const after = middleOf(device);
    const translate = `calc(-50% + ${before.x - after.x}px) calc(-50% + ${before.y - after.y}px)`;
    // It has no end of its own: that is the style, which may change on the way.
    device.animate([{ scale, rotate, translate, offset: 0 }], { ...MOVE, id: "move" });
  }

  #fit(): void {
    const isAcross = angleOf(this.orientation) % 180 !== 0;
    const { width, height } = isAcross ? { width: this.#size.height, height: this.#size.width } : this.#size;
    const { clientWidth, clientHeight } = main;
    const largest = Math.min((clientWidth - 2 * MARGIN) / width, (clientHeight - 2 * MARGIN) / height);
    this.#scale = this.zoom === "fit" ? Math.max(0.1, largest) : this.zoom;
    device.style.scale = String(this.#scale);
    // While it turns, its corners reach out of the room, and that is nothing to scroll to.
    main.style.overflow = this.zoom === "fit" ? "hidden" : "";
    room.style.width = `${width * this.#scale + 2 * MARGIN}px`;
    room.style.height = `${height * this.#scale + 2 * MARGIN}px`;
    this.#onZoom(this.zoom, this.#scale, this.#longest * this.#scale);
    clearTimeout(this.#settling);
    this.#settling = setTimeout(() => this.#sharpen(), SETTLED_MS);
  }

  #key({ name, image, pressed, out, page, usage, ...box }: SideKey): HTMLButtonElement {
    const key = document.createElement("button");
    key.type = "button";
    key.className = "key";
    key.title = KEYS[name] ?? name;
    place(key, box);
    key.style.setProperty("--out-x", `${out.x * box.width}px`);
    key.style.setProperty("--out-y", `${out.y * box.height}px`);
    for (const [src, className] of [
      [image, "up"],
      [pressed ?? image, "pressed"],
    ] as const) {
      const img = document.createElement("img");
      Object.assign(img, { src, className, alt: "", draggable: false });
      key.append(img);
    }
    // It is held for as long as the pointer is.
    let isDown = false;
    const hold = (down: boolean) => {
      if (isDown === down) return;
      isDown = down;
      this.#send({ side: down ? "down" : "up", page, usage });
    };
    key.addEventListener("pointerdown", ({ button, pointerId }) => {
      if (button !== 0) return;
      key.setPointerCapture(pointerId);
      hold(true);
    });
    key.addEventListener("pointerup", () => hold(false));
    key.addEventListener("pointercancel", () => hold(false));
    // From the keyboard, where no pointer was.
    key.addEventListener("click", ({ detail }) => {
      if (detail !== 0) return;
      hold(true);
      hold(false);
    });
    return key;
  }
}

function middleOf(element: HTMLElement): { x: number; y: number } {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
}

/** Whether a picture is of this screen: as many pixels for a point across as down. */
const isOf = (screen: { width: number; height: number }, pixels: { width: number; height: number }) =>
  Math.abs(pixels.width / screen.width - pixels.height / screen.height) < 0.05;

function place(
  { style }: HTMLElement,
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
) {
  Object.assign(style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
}
