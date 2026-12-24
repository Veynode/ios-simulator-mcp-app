import { setTimeout as sleep } from "node:timers/promises";

/** `at`: when it was done, in ms of the page's own clock. */
export type Timed<Said> = { at: number; said: Said };

type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };

/** After such a pause nothing is on its way that has to keep its distance. */
const PAUSE_MS = 150;

/**
 * Does what a page says with the pauses that the person made. It comes in bundles, late by turns, and one bundle may
 * overtake another: done as it comes, a swipe would jump and be thrown too far.
 */
export class Pace<Said> {
  readonly #do: (said: Said) => unknown;
  /** Those that came before their turn, by their number. */
  readonly #early = new Map<number, Timed<Said>[]>();
  #turn = 1;
  #line = Promise.resolve();
  /** How far the page's clock is behind ours, with the time it takes to come here. */
  #behind = 0;
  #last = -Infinity;

  readonly #clock: Clock;

  constructor(work: (said: Said) => unknown, clock: Clock = { now: () => performance.now(), sleep }) {
    this.#do = work;
    this.#clock = clock;
  }

  /** `number`: the page counts its bundles from 1. */
  hear(number: number, bundle: Timed<Said>[]): void {
    this.#early.set(number, bundle);
    for (let next; (next = this.#early.get(this.#turn)); this.#turn++) {
      this.#early.delete(this.#turn);
      for (const one of next) this.#line = this.#line.then(() => this.#play(one));
    }
  }

  async #play({ at, said }: Timed<Said>): Promise<void> {
    const now = this.#clock.now();
    const wait = at + this.#behind - now;
    // One that is late makes all that follow as late, until there is a pause.
    if (wait <= 0 || at - this.#last > PAUSE_MS) this.#behind = now - at;
    else await this.#clock.sleep(wait);
    this.#last = at;
    await this.#do(said);
  }
}
