import { type FromPage, type Heard, QUESTIONS, type Said } from "../messages";
import { bytesOf } from "./bytes";
import { call } from "./host";
import type { Hearer, Way } from "./near";

/** What is done within this goes together. */
const BUNDLE_MS = 40;
/** That pictures were seen waits so long for the next question to take it along. */
const TELL_MS = 100;

/** The server answers after 10 seconds, also when nothing is new. */
const HEAR_MS = 20_000;

/** One that was lost, and does not know yet that nobody is there any more. */
let unsaid: string | undefined;

const leave = (ticket: string) => void call("hear", { ticket, seen: 0, leave: true }).catch(() => {});

/** The way round by the host, which carries it wherever it shows this page: to a phone, or to another computer. */
export function far(ticket: string, { onUnit, onNews, onEnd }: Hearer): Way {
  // Else a finger stays down there, and its video goes on, until it has waited long enough for the next question.
  if (unsaid !== undefined) leave(unsaid);
  unsaid = undefined;
  let isOver = false;
  let open = 0;
  let isHearing = false;
  /** Pictures that the server has not been told about. */
  let owed = 0;
  let telling: ReturnType<typeof setTimeout> | undefined;
  /** Which answer is next, and those that came before it. */
  let next = 1;
  const early = new Map<number, Heard>();

  const end = (why: string, isLost: boolean) => {
    if (isOver) return;
    isOver = true;
    clearTimeout(telling);
    if (isLost) unsaid = ticket;
    onEnd(why, isLost);
  };
  const lost = (error: unknown) => end(error instanceof Error ? error.message : String(error), true);

  const owing = () => {
    clearTimeout(telling);
    telling = undefined;
    const pictures = owed;
    owed = 0;
    return pictures;
  };
  const ask = async () => {
    open++;
    try {
      const heard = await call<Heard>("hear", { ticket, seen: owing() }, HEAR_MS);
      early.set(heard.number, heard);
    } catch (error) {
      return lost(error);
    }
    isHearing = true;
    try {
      for (let heard; !isOver && (heard = early.get(next)); next++) {
        early.delete(next);
        for (const news of heard.news) onNews(news);
        for (const unit of heard.units) onUnit(bytesOf(unit));
        if (heard.ended !== undefined) end(heard.ended, false);
      }
    } finally {
      isHearing = false;
      open--;
    }
    keepAsking();
  };
  const keepAsking = () => {
    while (!isOver && open < QUESTIONS) void ask();
  };

  let count = 0;
  let said: Said["said"] = [];
  let bundling = false;
  const say = (more: Pick<Said, "drawing"> = {}) => {
    const words = { ticket, number: ++count, said, ...more } satisfies Said;
    said = [];
    call("say", words).catch(lost);
  };
  const bundle = () => {
    bundling = said.length > 0 && !isOver;
    if (!bundling) return;
    say();
    setTimeout(bundle, BUNDLE_MS);
  };
  const add = (message: FromPage) => {
    if (isOver) return;
    said.push({ at: Math.round(performance.now()), said: message });
    if (!bundling) bundle();
  };

  keepAsking();
  return {
    send: (message) => {
      if (!(message instanceof Blob)) return add(message);
      const reader = new FileReader();
      reader.addEventListener("load", () => {
        if (!isOver) say({ drawing: (reader.result as string).split(",")[1] ?? "" });
      });
      reader.readAsDataURL(message);
    },
    seen: (pictures) => {
      owed += pictures;
      // The next question is asked once all of an answer has been heard, and says it.
      if (isOver || isHearing) return;
      // Each call costs a phone more than what is in it.
      telling ??= setTimeout(() => add({ seen: owing() }), TELL_MS);
    },
    leave: () => {
      if (isOver) return;
      isOver = true;
      clearTimeout(telling);
      leave(ticket);
    },
  };
}
