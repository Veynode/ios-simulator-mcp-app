import { afterEach, beforeEach, expect, jest, test } from "bun:test";

import { Painter } from "./painter";

type Fake = {
  width: number;
  height: number;
  kind?: string;
  drawn: unknown[];
  heard: Map<string, (event: Event) => void>;
};
let canvases: Fake[] = [];
/** On the page now. */
let shown: Fake | undefined;
const GL = new Proxy({}, { get: (_, name) => (name === "createShader" ? () => null : () => ({})) });
function canvasOf(): Fake {
  const canvas: Fake = { width: 300, height: 150, drawn: [], heard: new Map() };
  canvases.push(canvas);
  const texImage2D = (...all: unknown[]) => canvas.drawn.push(all.at(-1));
  const drawImage = (picture: unknown) => canvas.drawn.push(picture);
  const gl = new Proxy(GL, { get: (_, name) => (name === "texImage2D" ? texImage2D : Reflect.get(GL, name)) });
  return Object.assign(canvas, {
    getContext: (kind: string) => {
      canvas.kind = kind;
      return kind === "2d" ? { canvas, drawImage } : hasGl ? gl : null;
    },
    addEventListener: (name: string, hear: (event: Event) => void) => canvas.heard.set(name, hear),
  });
}
/** The pictures that were closed. */
let past: unknown[] = [];
/** Whether the pixels of all pictures are gone. */
let isDead = false;
let hasGl = true;
class Frame {
  displayWidth = 10;
  displayHeight = 20;
  close(): void {
    past.push(this);
  }
}
const frame = () => new Frame() as unknown as VideoFrame;
const host = {
  querySelector: () => shown ?? null,
  replaceChildren: (canvas: Fake) => (shown = canvas),
} as unknown as HTMLElement;
const tell = (canvas: Fake | undefined, name: string) => canvas?.heard.get(name)?.({ preventDefault() {} } as Event);

const before = {
  VideoFrame: globalThis.VideoFrame,
  document: globalThis.document,
  OffscreenCanvas: globalThis.OffscreenCanvas,
};
beforeEach(() => {
  canvases = [];
  past = [];
  shown = undefined;
  isDead = false;
  hasGl = true;
  const getImageData = () => ({ data: [0, 0, 0, isDead ? 0 : 255] });
  Object.assign(globalThis, {
    VideoFrame: Frame,
    document: { createElement: canvasOf, addEventListener: () => {} },
    OffscreenCanvas: class {
      getContext = () => ({ drawImage() {}, getImageData });
    },
  });
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  Object.assign(globalThis, before);
});

test("draws with 2D while a browser has taken WebGL away, and with WebGL again once it is back", () => {
  const painter = new Painter(host);
  const [one, two] = [frame(), frame()];
  painter.paint(one);
  const gl = shown;
  expect(gl).toMatchObject({ kind: "webgl2", width: 10, height: 20, drawn: [one] });
  tell(gl, "webglcontextlost");
  expect(shown).toMatchObject({ kind: "2d", width: 10, height: 20, drawn: [one] });
  painter.paint(two);
  expect(shown?.drawn).toEqual([one, two]);
  expect(past).toEqual([one]);
  tell(gl, "webglcontextrestored");
  expect(shown).toBe(gl);
  expect(shown).toMatchObject({ width: 10, height: 20, drawn: [one, two] });
});

test("leaves the page as it is when the picture is gone too, and asks once for another", () => {
  const painter = new Painter(host);
  const ask = (painter.onGone = jest.fn());
  const [last, next] = [frame(), frame()];
  painter.paint(last);
  isDead = true;
  tell(shown, "webglcontextlost");
  expect(shown).toMatchObject({ kind: "webgl2", drawn: [last] });
  expect(ask).not.toHaveBeenCalled();
  jest.runAllTimers();
  expect(ask).toHaveBeenCalledTimes(1);
  painter.paint(next);
  expect(shown).toMatchObject({ kind: "webgl2", drawn: [next] });
});

test("does not ask for a picture when one comes by itself", () => {
  const painter = new Painter(host);
  const ask = (painter.onGone = jest.fn());
  painter.paint(frame());
  isDead = true;
  tell(shown, "webglcontextlost");
  painter.paint(frame());
  jest.runAllTimers();
  expect(ask).not.toHaveBeenCalled();
});

test("draws a picture that is no video with 2D, and each kind on a canvas that it keeps", () => {
  const painter = new Painter(host);
  const still = { width: 5, height: 6, close() {} } as unknown as ImageBitmap;
  painter.paint(still);
  painter.paint(still);
  expect(shown).toMatchObject({ kind: "2d", width: 5, height: 6, drawn: [still, still] });
  painter.paint(frame());
  const gl = shown;
  painter.paint(frame());
  expect(shown).toBe(gl!);
  expect(shown).toMatchObject({ kind: "webgl2", width: 10, height: 20 });
  expect(canvases).toHaveLength(2);
});

test("keeps its canvas where there is no WebGL", () => {
  hasGl = false;
  const painter = new Painter(host);
  const all = [frame(), frame(), frame()];
  for (const one of all) painter.paint(one);
  expect(shown).toMatchObject({ kind: "2d", drawn: all });
  // The one that was asked for WebGL, and the one that is drawn on.
  expect(canvases).toHaveLength(2);
});
