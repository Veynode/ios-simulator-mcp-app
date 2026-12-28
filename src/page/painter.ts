type Picture = VideoFrame | ImageBitmap;
/** Something to draw, and how large it is. */
export type Layer = { image: CanvasImageSource; width: number; height: number };
type Brush = {
  canvas: HTMLCanvasElement;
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

/** One that is no video. They are few, and WebGL in Safari leaves out the colours that a file says it has. */
const isStill = (picture: Picture) => !(picture instanceof VideoFrame);

/** When Safari's graphics process has ended, all pictures of before are empty, and only a new one helps. */
function isEmpty(picture: Picture): boolean {
  const pen = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  pen?.drawImage(picture, 0, 0, 1, 1);
  return pen?.getImageData(0, 0, 1, 1).data[3] === 0;
}
/** So long after that a new one may still come by itself. */
const SOON_MS = 500;

/**
 * Draws the screen on a canvas that it puts into `host`, and keeps the last picture, also while no other comes. Not with
 * `drawImage`: Safari turns all of a picture into another form for that, which takes ten times the power. Nor with
 * WebGPU, which saves only a little more: Safari never frees its last pictures, up to 100 MB each time a page like this
 * was opened.
 */
export class Painter {
  readonly #host: HTMLElement;
  #brush: Brush | undefined;
  #last: Picture | undefined;
  #gl: Brush | undefined;
  #isGlLost = false;
  #waiting: ReturnType<typeof setTimeout> | undefined;
  /** The last picture is gone for good, and no other has come: it has to be asked for. */
  onGone = () => {};

  constructor(host: HTMLElement) {
    this.#host = host;
    // A phone may have taken what was drawn while the page was not seen.
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && this.#drawAgain());
  }

  /** Draws it, and closes it when it is not needed any more. */
  paint(picture: Picture): void {
    const before = this.#last;
    this.#last = picture;
    if (before && isStill(before) !== isStill(picture)) this.#brush = undefined;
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
    const { canvas, draw } = (this.#brush ??= this.#newBrush(picture));
    const { width, height } = sizeOf(picture);
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    draw(picture);
  }

  /** An empty one is not drawn: what is on the page may still show it. */
  #drawAgain(): void {
    clearTimeout(this.#waiting);
    const picture = this.#last;
    if (!picture) return;
    if (!isEmpty(picture)) return this.#draw();
    this.#waiting = setTimeout(() => this.#last === picture && this.onGone(), SOON_MS);
  }

  /** One that WebGL has drawn on takes nothing else. */
  #newBrush(picture: Picture): Brush {
    const mayBeGl = !this.#isGlLost && !isStill(picture);
    const brush = (mayBeGl && (this.#gl ??= this.#glBrush())) || this.#flatBrush();
    this.#show(brush.canvas);
    return brush;
  }

  #show(canvas: HTMLCanvasElement): void {
    const old = this.#host.querySelector("canvas");
    if (old === canvas) return;
    this.#host.replaceChildren(canvas);
    // Its memory is not needed meanwhile.
    if (old) old.width = old.height = 0;
  }

  #flatBrush(): Brush {
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d", { alpha: false });
    return { canvas, draw: (picture) => pen?.drawImage(picture, 0, 0) };
  }

  #glBrush(): Brush | undefined {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    if (!gl) return undefined;
    prepare(gl);
    const drawElsewhere = () => {
      this.#brush = undefined;
      this.#drawAgain();
    };
    // A phone takes the context from a page that is not seen, and any browser the oldest when there are too many. It may
    // never give that back, and does so only to one that prevents this.
    canvas.addEventListener("webglcontextlost", (lost) => {
      // The next picture gets another. This one would be cleared when it comes back, and still shows what was there.
      if (this.#last && isEmpty(this.#last)) this.#gl = undefined;
      else {
        lost.preventDefault();
        this.#isGlLost = true;
      }
      drawElsewhere();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      prepare(gl);
      this.#isGlLost = false;
      drawElsewhere();
    });
    const draw = (picture: Picture) => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    return { canvas, draw };
  }
}
