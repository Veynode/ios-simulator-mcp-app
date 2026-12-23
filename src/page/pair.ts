type Place = { x: number; y: number };

const MIDDLE = { x: 0.5, y: 0.5 };

/**
 * Two fingers from one pointer, as in Apple's Simulator: the other one is across the middle of the screen. With shift
 * they keep their distance and move together, which puts that middle elsewhere. Places are from 0 to 1.
 */
export class Pair {
  #middle: Place = MIDDLE;
  #last: Place | undefined;

  /** Where both are when the pointer is there. */
  at({ x, y }: Place, together: boolean): [Place, Place] {
    if (together && this.#last)
      this.#middle = { x: this.#middle.x + x - this.#last.x, y: this.#middle.y + y - this.#last.y };
    this.#last = { x, y };
    return [
      { x, y },
      { x: 2 * this.#middle.x - x, y: 2 * this.#middle.y - y },
    ];
  }

  /** The next ones are around the middle of the screen again. */
  end(): void {
    this.#middle = MIDDLE;
    this.#last = undefined;
  }
}
