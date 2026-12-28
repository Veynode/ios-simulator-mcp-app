import type { Element, Orientation } from "../messages";
import { placeOf } from "./input";
import type { Layer } from "./painter";
import { angleOf } from "../turn";
import { quoted } from "../quoted";

const COLOR = "#ff453a";
/** Of a line, to the width of the screen. */
const THICK = 0.012;

type Point = { x: number; y: number };

/** The person draws on the screen. */
export class Drawing {
  readonly #canvas: HTMLCanvasElement;
  readonly #below: () => Layer | undefined;
  readonly #orientation: () => Orientation;
  #lines: Point[][] = [];
  /** The one that is being drawn. */
  #line: Point[] | undefined;

  constructor(canvas: HTMLCanvasElement, below: () => Layer | undefined, orientation: () => Orientation) {
    this.#canvas = canvas;
    this.#below = below;
    this.#orientation = orientation;
    const add = (event: PointerEvent) => {
      const { x, y } = placeOf(canvas, event, orientation());
      this.#line?.push({ x, y });
      this.#draw();
    };
    canvas.addEventListener("pointerdown", (event) => {
      if (this.#line || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      this.#line = [];
      this.#lines.push(this.#line);
      add(event);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (this.#line) add(event);
    });
    const end = () => (this.#line = undefined);
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  get isEmpty(): boolean {
    return this.#lines.length === 0;
  }

  open(): void {
    const { width, height } = this.#below() ?? this.#canvas;
    Object.assign(this.#canvas, { width, height, hidden: false });
    this.clear();
  }

  close(): void {
    // It is as large in memory as the picture below it.
    Object.assign(this.#canvas, { width: 0, height: 0, hidden: true });
    this.#line = undefined;
    this.#lines = [];
  }

  undo(): void {
    this.#lines.pop();
    this.#draw();
  }

  clear(): void {
    this.#lines = [];
    this.#draw();
  }

  /** The screen with the lines on it, turned as it is seen. */
  picture(isFar: boolean): Promise<Blob> {
    const { width, height } = this.#canvas;
    const lines = { image: this.#canvas, width, height };
    return pictureOf([this.#below() ?? lines, lines], this.#orientation(), isFar);
  }

  #draw(): void {
    const { width, height } = this.#canvas;
    const pen = this.#canvas.getContext("2d")!;
    pen.clearRect(0, 0, width, height);
    Object.assign(pen, { strokeStyle: COLOR, lineWidth: width * THICK, lineCap: "round", lineJoin: "round" });
    for (const [first, ...others] of this.#lines) {
      if (!first) continue;
      pen.beginPath();
      pen.moveTo(first.x * width, first.y * height);
      // One that is only pressed is a dot. WebKit draws nothing for a line without a length.
      for (const { x, y } of others.length > 0 ? others : [{ ...first, x: first.x + 0.0001 }])
        pen.lineTo(x * width, y * height);
      pen.stroke();
    }
  }
}

/** So many pixels its longer side has. */
const SMALL = 160;

/** What is on them now as a file, turned as it is seen: the screen first, and what lies over it. */
export async function pictureOf(layers: [Layer, ...Layer[]], orientation: Orientation, isFar: boolean): Promise<Blob> {
  const { width, height } = layers[0];
  const angle = angleOf(orientation);
  const isAcross = angle % 180 !== 0;
  const whole = new OffscreenCanvas(isAcross ? height : width, isAcross ? width : height);
  const pen = whole.getContext("2d")!;
  pen.translate(whole.width / 2, whole.height / 2);
  pen.rotate((angle * Math.PI) / 180);
  for (const { image } of layers) pen.drawImage(image, -width / 2, -height / 2, width, height);
  // A phone would send a PNG of a photo for many seconds.
  return whole.convertToBlob(isFar ? { type: "image/jpeg", quality: 0.9 } : { type: "image/png" });
}

/** The screen as it is seen, small. */
export function drawSmall(small: HTMLCanvasElement, screen: Layer, orientation: Orientation): void {
  const angle = angleOf(orientation);
  const scale = SMALL / Math.max(screen.width, screen.height);
  const [width, height] = [screen.width * scale, screen.height * scale];
  const isAcross = angle % 180 !== 0;
  Object.assign(small, { width: isAcross ? height : width, height: isAcross ? width : height });
  const pen = small.getContext("2d")!;
  pen.translate(small.width / 2, small.height / 2);
  pen.rotate((angle * Math.PI) / 180);
  pen.drawImage(screen.image, -width / 2, -height / 2, width, height);
}

/** The smallest of those at a place: the others are around it. */
export function elementAt(elements: Element[], { x, y }: Point): Element | undefined {
  const at = elements.filter((one) => x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height);
  return at.toSorted((a, b) => a.width * a.height - b.width * b.height)[0];
}

/** What the agent is told of one. */
export function describe({ kind, label, id, value }: Element): string {
  const more = [id && `identifier ${quoted(id)}`, value && `value ${quoted(value)}`].filter(Boolean).join(", ");
  return `${kind}${label ? ` ${quoted(label)}` : ""}${more ? ` (${more})` : ""}`;
}
