import { type Gpu, openGpu } from "./gpu";

type Picture = VideoFrame | ImageBitmap;
/** Something to draw, and how large it is. */
export type Layer = { image: CanvasImageSource; width: number; height: number };
type Brush = {
  canvas: HTMLCanvasElement;
  isGpu?: true;
  /** On all of the canvas, which has the picture's size. */
  draw: (picture: Picture) => void;
};

const CORNERS = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(at * vec2(2, -2) + vec2(-1, 1), 0, 1);
}`;
/** With less precision it misses pixels of a screen that is longer than 2048. */
const COLOR = `#version 300 es
precision highp float;
uniform sampler2D picture;
in vec2 at;
out vec4 color;
void main() {
  color = vec4(textureLod(picture, at, 0.0).rgb, 1);
}`;

/** Makes ready what draws the texture that is bound. */
function prepare(gl: WebGL2RenderingContext): void {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, CORNERS],
    [gl.FRAGMENT_SHADER, COLOR],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

const sizeOf = (picture: Picture) =>
  "displayWidth" in picture ? { width: picture.displayWidth, height: picture.displayHeight } : picture;

/**
 * Draws the screen on a canvas that it puts into `host`, and keeps the last picture, also while no other comes. Not with
 * `drawImage`: Safari turns all of a picture into another form for that, which takes ten times the power.
 */
export class Painter {
  readonly #host: HTMLElement;
  #brush: Brush | undefined;
  #last: Picture | undefined;
  #gpu: Gpu | undefined;
  #gpuIs: "unasked" | "asked" | "gone" = "unasked";

  constructor(host: HTMLElement) {
    this.#host = host;
    // A phone may have taken what was drawn while the page was not seen.
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && this.#draw());
  }

  /** Draws it, and closes it when it is not needed any more. */
  paint(picture: Picture): void {
    this.#askForGpu();
    const before = this.#last;
    this.#last = picture;
    // It is ready only now.
    if (this.#gpu && !this.#brush?.isGpu) this.#brush = undefined;
    try {
      this.#draw();
    } finally {
      before?.close();
    }
  }

  /** The last picture: it cannot be read from the canvas, which keeps nothing after a frame. */
  get shown(): Layer | undefined {
    if (!this.#last) return undefined;
    const { width, height } = sizeOf(this.#last);
    return { image: this.#last, width, height };
  }

  #draw(): void {
    const picture = this.#last;
    if (!picture) return;
    try {
      this.#drawWith((this.#brush ??= this.#gpuBrush() ?? this.#glBrush()), picture);
    } catch (error) {
      if (!this.#gpu) throw error;
      this.#leaveGpu();
    }
  }

  #drawWith({ canvas, draw }: Brush, picture: Picture): void {
    const { width, height } = sizeOf(picture);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    draw(picture);
  }

  /** One that WebGL has drawn on takes no WebGPU, and the other way. */
  #newCanvas(): HTMLCanvasElement {
    const old = this.#host.querySelector("canvas");
    const canvas = document.createElement("canvas");
    this.#host.replaceChildren(canvas);
    // Safari keeps what was drawn with WebGPU for good, even when the canvas itself is collected.
    if (old) old.width = old.height = 0;
    return canvas;
  }

  #gpuBrush(): Brush | undefined {
    if (!this.#gpu) return undefined;
    const canvas = this.#newCanvas();
    const drawFrame = this.#gpu.on(canvas);
    if (!drawFrame) throw new Error("There is no canvas for WebGPU");
    const draw = (picture: Picture) => {
      if (picture instanceof VideoFrame) return drawFrame(picture);
      // It reads nothing else than a frame of a video.
      const frame = new VideoFrame(picture, { timestamp: 0 });
      try {
        drawFrame(frame);
      } finally {
        frame.close();
      }
    };
    return { canvas, draw, isGpu: true };
  }

  #glBrush(): Brush {
    const canvas = this.#newCanvas();
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    if (!gl) {
      const pen = canvas.getContext("2d", { alpha: false });
      return { canvas, draw: (picture) => pen?.drawImage(picture, 0, 0) };
    }
    prepare(gl);
    // A phone takes the context from a page that is not seen, and gives it back only to one that says this.
    canvas.addEventListener("webglcontextlost", (lost) => lost.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => {
      if (this.#brush?.canvas !== canvas) return;
      prepare(gl);
      this.#draw();
    });
    const draw = (picture: Picture) => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    return { canvas, draw };
  }

  /**
   * Only in Safari and what else is made of WebKit, which knows this event. Nothing waits for it, as it may never answer:
   * until then all is drawn with WebGL.
   */
  #askForGpu(): void {
    if (this.#gpuIs !== "unasked" || !("GestureEvent" in globalThis) || !navigator.gpu) return;
    this.#gpuIs = "asked";
    const leave = () => this.#leaveGpu();
    openGpu(navigator.gpu, leave).then((gpu) => {
      if (this.#gpuIs === "asked") this.#gpu = gpu;
      else gpu?.close();
    }, leave);
  }

  /** After the first thing that goes wrong it is not tried again, as long as this page is open. */
  #leaveGpu(): void {
    if (this.#gpuIs === "gone") return;
    this.#gpuIs = "gone";
    const gpu = this.#gpu;
    this.#gpu = undefined;
    if (this.#brush?.isGpu || !this.#brush) {
      this.#brush = undefined;
      this.#draw();
    }
    gpu?.close();
  }
}
