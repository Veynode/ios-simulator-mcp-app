import { type FromPage, type Heard, QUESTIONS, type Said, type ToPage, UNIT } from "../messages";
import { fromPage } from "./from-page";
import { Pace } from "./pace";
import type { Page, Watcher } from "./screens";

/** So long a question for what is new is open at most: on its way there may be somebody who gives up on a silent one. */
const OPEN_MS = 10_000;
/** With no question for so long the page is gone. */
const GONE_MS = 5000;
/** Of the last so many ways there and back the shortest says how it is now. One alone may have been late by chance. */
const TRIPS = 3;
/** What is so much longer than the shortest there was waits on its way, behind what was sent before. */
const isJammed = (trip: number, shortest: number) => trip > shortest * 1.25 + 30;
/** After that it goes on carefully for so long: it would fill up again. */
const CAREFUL_MS = 10_000;
/** So long is counted how many pictures go out. */
const COUNT_MS = 1000;
/** Between two answers with pictures is at most this. */
const APART_MS = 100;
/** Sound comes in pieces of 20 ms. By itself it waits for so long, for each answer costs a phone more than what is in it. */
const SOUND_MS = 60;
/** So many pictures are on their way, at least and at most. */
const FEW = 8;
const MANY = 45;
const USUAL = 13;

const isPicture = ([kind]: Uint8Array) => kind === UNIT.key || kind === UNIT.delta;

/**
 * A page that cannot connect to this computer's own address, for it is on a phone or on another computer. Its host
 * carries everything: the page always has a few questions open for what is new, and tells what the person does.
 */
export class Far implements Page {
  readonly data: Watcher;
  readonly #hear: (said: FromPage) => unknown;
  readonly #onGone: () => void;
  readonly #pace: Pace<FromPage>;
  #units: Uint8Array[] = [];
  #news: ToPage[] = [];
  #ended: string | undefined;
  #count = 0;
  #asked = 0;
  readonly #asking: ((heard: Heard) => void)[] = [];
  #late: ReturnType<typeof setTimeout> | undefined;
  #due: ReturnType<typeof setTimeout> | undefined;
  /** Since when sound waits. */
  #soundAt: number | undefined;
  /** When those answers were given that the page has not asked again after. */
  readonly #answered: number[] = [];
  /** Of all ways there and back, in ms. A phone in another network connects anew. */
  #shortest: number | undefined;
  #trips: number[] = [];
  #jammedAt = -Infinity;
  /** When the last pictures went out. */
  #sent: number[] = [];

  constructor(data: Watcher, hear: (said: FromPage) => unknown, onGone: () => void) {
    this.data = data;
    this.#hear = hear;
    this.#onGone = onGone;
    this.#pace = new Pace((said) => data.gone.signal.aborted || hear(said));
    this.#wait();
  }

  /**
   * As many as are shown while one goes there and the word of it comes back. With fewer the picture would stand still,
   * and with more it would be late on a slow way.
   */
  get most(): number {
    if (this.#shortest === undefined) return USUAL;
    if (performance.now() - this.#jammedAt < CAREFUL_MS)
      // What really arrives, and a little more to find out whether there is room again.
      return Math.min(MANY, 2 + Math.ceil((this.#sent.length / COUNT_MS) * this.#shortest * 1.25));
    return Math.min(MANY, Math.max(FEW, 4 + Math.ceil(this.#shortest * 0.09)));
  }

  send(news: string): void {
    this.#news.push(JSON.parse(news) as ToPage);
    this.#give();
  }

  sendBinary(unit: Uint8Array): void {
    this.#units.push(unit);
    if (unit[0] === UNIT.sound) this.#soundAt ??= performance.now();
    this.#give();
  }

  /** The page hears of it with the next answer. */
  close(_code?: number, why = ""): void {
    this.#ended ??= why;
    this.#give();
  }

  say({ number, said }: Pick<Said, "number" | "said">): void {
    const known = said.flatMap((one) => (fromPage(one.said) ? [one] : []));
    // The next pictures do not wait until a text is typed.
    for (const { said: one } of known) if ("seen" in one) this.#hear(one);
    this.#pace.hear(
      number,
      known.filter(({ said: one }) => !("seen" in one)),
    );
  }

  /** What is new, once there is something. */
  next(): Promise<Heard> {
    clearTimeout(this.#late);
    // It asks a few times at the beginning, and then once after each answer.
    if (++this.#asked > QUESTIONS) this.#measure();
    return new Promise((resolve) => {
      const enough = setTimeout(() => {
        this.#asking.splice(this.#asking.indexOf(answer), 1);
        answer(this.#take());
      }, OPEN_MS);
      const answer = (heard: Heard) => {
        clearTimeout(enough);
        this.#answered.push(performance.now());
        resolve(heard);
        if (this.#asking.length === 0) this.#wait();
      };
      this.#asking.push(answer);
      this.#give();
    });
  }

  #measure(): void {
    const answered = this.#answered.shift();
    if (answered === undefined) return;
    const trip = performance.now() - answered;
    this.#trips = [...this.#trips.slice(1 - TRIPS), trip];
    this.#shortest = Math.min(trip, this.#shortest ?? trip);
    if (isJammed(Math.min(...this.#trips), this.#shortest)) this.#jammedAt = performance.now();
  }

  #take(): Heard {
    const now = performance.now();
    const pictures = this.#units.filter(isPicture).map(() => now);
    this.#sent = [...this.#sent.filter((at) => now - at < COUNT_MS), ...pictures];
    const units = this.#units.map((unit) => Buffer.from(unit).toString("base64"));
    const heard: Heard = { number: ++this.#count, news: this.#news, units };
    if (this.#ended !== undefined) heard.ended = this.#ended;
    [this.#news, this.#units, this.#soundAt] = [[], [], undefined];
    return heard;
  }

  /** Answers a question when there is something new, and when it is time for that. */
  #give(): void {
    clearTimeout(this.#due);
    while (this.#asking.length > 0) {
      const wait = this.#waitFor();
      if (wait === undefined) return;
      if (wait > 0) return void (this.#due = setTimeout(() => this.#give(), wait));
      this.#asking.shift()!(this.#take());
    }
  }

  /** So many ms until what there is goes out. Undefined: there is nothing. */
  #waitFor(): number | undefined {
    if (this.#news.length > 0 || this.#ended !== undefined) return 0;
    const now = performance.now();
    // All questions would be used up at once else, and the next picture had to wait until one is back.
    if (this.#units.some((unit) => isPicture(unit) || unit[0] === UNIT.still))
      return Math.max(0, (this.#answered.at(-1) ?? 0) + Math.min(APART_MS, (this.#shortest ?? 0) / QUESTIONS) - now);
    // What describes the video is of no use without the picture that comes right after it.
    return this.#soundAt === undefined ? undefined : Math.max(0, this.#soundAt + SOUND_MS - now);
  }

  /** Nobody asks now. */
  #wait(): void {
    clearTimeout(this.#late);
    this.#late = setTimeout(this.#onGone, GONE_MS);
  }

  leave(): void {
    clearTimeout(this.#late);
    this.close();
    clearTimeout(this.#due);
  }
}
