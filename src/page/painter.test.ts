import { afterEach, beforeEach, expect, mock, test } from "bun:test";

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
let gone = () => {};
let answer: (gpu: unknown) => void = () => {};
let breaks = false;
const closed = mock();
await mock.module("./gpu", () => ({
  openGpu: (_: unknown, whenGone: () => void) => {
    gone = whenGone;
    return new Promise((done) => (answer = done));
  },
}));
const { Painter } = await import("./painter");

const gpu = {
  on: (canvas: Fake) => {
    canvas.kind = "webgpu";
    return (picture: unknown) => {
      if (breaks) throw new Error("It broke");
      canvas.drawn.push(picture);
    };
  },
  close: closed,
};
const GL = new Proxy({}, { get: (_, name) => (name === "createShader" ? () => null : () => ({})) });
function canvasOf(): Fake {
  const canvas: Fake = { width: 300, height: 150, drawn: [], heard: new Map() };
  canvases.push(canvas);
  return Object.assign(canvas, {
    getContext: (kind: string) => {
      canvas.kind = kind;
      const texImage2D = (...all: unknown[]) => canvas.drawn.push(all.at(-1));
      return new Proxy(GL, { get: (gl, name) => (name === "texImage2D" ? texImage2D : Reflect.get(gl, name)) });
    },
    addEventListener: (name: string, hear: (event: Event) => void) => canvas.heard.set(name, hear),
  });
}
/** The pictures that were closed. */
let past: unknown[] = [];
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
const answered = async () => {
  answer(gpu);
  await new Promise((done) => setImmediate(done));
};

const before = { document: globalThis.document, gpu: Object.getOwnPropertyDescriptor(navigator, "gpu") };
beforeEach(() => {
  canvases = [];
  past = [];
  shown = undefined;
  breaks = false;
  closed.mockClear();
  Object.assign(globalThis, {
    document: { createElement: canvasOf, addEventListener: () => {} },
    GestureEvent: class {},
    VideoFrame: Frame,
  });
  Object.defineProperty(navigator, "gpu", { value: {}, configurable: true });
});
afterEach(() => {
  Object.assign(globalThis, { document: before.document });
  for (const name of ["GestureEvent", "VideoFrame"]) Reflect.deleteProperty(globalThis, name);
  if (before.gpu) Object.defineProperty(navigator, "gpu", before.gpu);
  else Reflect.deleteProperty(navigator, "gpu");
});

test("draws with WebGL until WebGPU is ready, then on a canvas of its own from the next picture on", async () => {
  const painter = new Painter(host);
  const [one, two] = [frame(), frame()];
  painter.paint(one);
  expect(shown).toMatchObject({ kind: "webgl2", width: 10, height: 20, drawn: [one] });
  await answered();
  expect(shown?.kind).toBe("webgl2");
  painter.paint(two);
  expect(shown).toMatchObject({ kind: "webgpu", drawn: [two] });
  expect(canvases[0]).toMatchObject({ width: 0, height: 0 });
  expect(past).toEqual([one]);
});

test("draws the last picture again with WebGL when WebGPU is lost, and does not go back", async () => {
  const painter = new Painter(host);
  painter.paint(frame());
  await answered();
  const last = frame();
  painter.paint(last);
  gone();
  gone();
  expect(shown).toMatchObject({ kind: "webgl2", drawn: [last] });
  expect(closed).toHaveBeenCalledTimes(1);
  painter.paint(frame());
  expect(canvases).toHaveLength(3);
});

test("a picture that WebGPU cannot draw is drawn with WebGL", async () => {
  const painter = new Painter(host);
  painter.paint(frame());
  await answered();
  breaks = true;
  const last = frame();
  painter.paint(last);
  expect(shown).toMatchObject({ kind: "webgl2", drawn: [last] });
  expect(past).not.toContain(last);
});

test("draws what is there again when the phone gives WebGL back, also once WebGPU is ready", async () => {
  const painter = new Painter(host);
  const last = frame();
  painter.paint(last);
  await answered();
  shown?.heard.get("webglcontextrestored")?.({} as Event);
  expect(shown?.drawn).toEqual([last, last]);
});
