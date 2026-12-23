import type { Touch } from "../messages";

type Point = { x: number; y: number };

/** All ways are parts of the screen. Shorter ones iOS takes for a tap, which would open what is there. */
const SHORTEST = 0.02;
/**
 * The finger gets slower the nearer it comes: in this time it does two thirds of what is left. iOS lets a list go on as
 * fast as the finger was at last, also when it has rested since.
 */
const SLOWING_MS = 50;
/** What is less than this is no way any more. */
const NOTHING = 0.0005;
/** It is lifted so long after it and the wheel have stopped. */
const REST_MS = 100;

/** An iPhone has no wheel: a finger is dragged the way that it is turned. */
export class Wheel {
  readonly #touch: (type: Touch["touch"], at: Point) => void;
  #start: Point = { x: 0, y: 0 };
  #at: Point = { x: 0, y: 0 };
  /** Where the finger still has to go from there. */
  #left: Point = { x: 0, y: 0 };
  #isDown = false;
  /** When it moved last, or the wheel did. */
  #moved = 0;
  #last = 0;
  #frame: number | undefined;

  constructor(touch: (type: Touch["touch"], at: Point) => void) {
    this.#touch = touch;
  }

  /** `way`: the way that what is under the pointer goes. */
  turn(at: Point, way: Point): void {
    if (this.#frame === undefined) {
      this.#start = this.#at = at;
      this.#left = { x: 0, y: 0 };
      this.#last = performance.now();
      this.#frame = requestAnimationFrame(this.#step);
    }
    this.#left = { x: this.#left.x + way.x, y: this.#left.y + way.y };
    this.#moved = performance.now();
  }

  end(): void {
    if (this.#frame !== undefined) cancelAnimationFrame(this.#frame);
    this.#frame = undefined;
    this.#lift();
  }

  readonly #step = (): void => {
    const now = performance.now();
    const passed = now - this.#last;
    this.#last = now;
    const far = Math.hypot(this.#left.x, this.#left.y);
    if (!this.#isDown && far >= SHORTEST) {
      this.#isDown = true;
      this.#touch("begin", this.#at);
    } else if (this.#isDown && far > NOTHING) {
      this.#move(1 - Math.exp(-passed / SLOWING_MS));
      this.#moved = now;
    } else if (now - this.#moved > REST_MS) return this.end();
    this.#frame = requestAnimationFrame(this.#step);
  };

  #move(part: number): void {
    const [x, y] = [this.#left.x * part, this.#left.y * part];
    this.#at = { x: this.#at.x + x, y: this.#at.y + y };
    this.#left = { x: this.#left.x - x, y: this.#left.y - y };
    this.#touch("move", this.#at);
    // At the edge it takes hold again where it began.
    if (Math.min(this.#at.x, this.#at.y) > 0 && Math.max(this.#at.x, this.#at.y) < 1) return;
    this.#lift();
    this.#at = this.#start;
  }

  #lift(): void {
    if (this.#isDown) this.#touch("end", this.#at);
    this.#isDown = false;
  }
}
