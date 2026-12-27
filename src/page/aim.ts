/** The device says that it has turned only after a while, or never, when what is on its screen does not turn. */
const LATE_MS = 1500;

/** Where a device is on its way to, so that a second press goes on from there and not from what is still seen. */
export class Aim<Way> {
  #to: Way | undefined;
  #at = 0;
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** `seen`: how it stands. `step`: from one way to the next. */
  next(seen: Way, step: (from: Way) => Way): Way {
    const isUnderWay = this.#to !== undefined && this.#now() - this.#at < LATE_MS;
    this.#to = step(isUnderWay ? this.#to! : seen);
    this.#at = this.#now();
    return this.#to;
  }

  /** Another device, or the same one anew. */
  forget(): void {
    this.#to = undefined;
  }
}
