import type { FromPage, Heard, Said, ToPage } from "../messages";
import { fromPage } from "./from-page";
import { Pace } from "./pace";
import type { Page, Watcher } from "./screens";

/** So long a question for what is new is open at most: on its way there may be somebody who gives up on a silent one. */
const OPEN_MS = 10_000;
/** With no question for so long the page is gone. */
const GONE_MS = 5000;

/**
 * A page that cannot connect to this computer's own address, for it is on a phone or on another computer. Its host
 * carries everything: the page always has a few questions open for what is new, and tells what the person does.
 */
export class Far implements Page {
  readonly data: Watcher;
  readonly #onGone: () => void;
  readonly #pace: Pace<FromPage>;
  #units: string[] = [];
  #news: ToPage[] = [];
  #ended: string | undefined;
  #count = 0;
  readonly #asking: (() => void)[] = [];
  #late: ReturnType<typeof setTimeout> | undefined;

  constructor(data: Watcher, hear: (said: FromPage) => unknown, onGone: () => void) {
    this.data = data;
    this.#onGone = onGone;
    this.#pace = new Pace((said) => data.gone.signal.aborted || hear(said));
    this.#wait();
  }

  send(news: string): void {
    this.#news.push(JSON.parse(news) as ToPage);
    this.#asking.shift()?.();
  }

  sendBinary(unit: Uint8Array): void {
    this.#units.push(Buffer.from(unit).toString("base64"));
    this.#asking.shift()?.();
  }

  /** The page hears of it with the next answer. */
  close(_code?: number, why = ""): void {
    this.#ended ??= why;
    for (const answer of this.#asking.splice(0)) answer();
  }

  say({ number, said }: Pick<Said, "number" | "said">): void {
    const known = said.flatMap((one) => (fromPage(one.said) ? [one] : []));
    this.#pace.hear(number, known);
  }

  /** What is new, once there is something. */
  async next(): Promise<Heard> {
    clearTimeout(this.#late);
    if (this.#units.length + this.#news.length === 0 && this.#ended === undefined) {
      const { promise, resolve } = Promise.withResolvers<void>();
      this.#asking.push(resolve);
      const enough = setTimeout(() => {
        this.#asking.splice(this.#asking.indexOf(resolve), 1);
        resolve();
      }, OPEN_MS);
      await promise;
      clearTimeout(enough);
    }
    const heard: Heard = { number: ++this.#count, news: this.#news, units: this.#units };
    if (this.#ended !== undefined) heard.ended = this.#ended;
    [this.#news, this.#units] = [[], []];
    if (this.#asking.length === 0) this.#wait();
    return heard;
  }

  /** Nobody asks now. */
  #wait(): void {
    clearTimeout(this.#late);
    this.#late = setTimeout(this.#onGone, GONE_MS);
  }

  leave(): void {
    clearTimeout(this.#late);
    this.close();
  }
}
