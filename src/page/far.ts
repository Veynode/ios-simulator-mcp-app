import type { FromPage, Heard, Said } from "../messages";
import { call } from "./host";
import type { Hearer, Way } from "./near";

/** So many questions are open at once: with one, a picture would wait until the last answer has gone both ways. */
const OPEN = 3;
/** What is done within this goes together. */
const BUNDLE_MS = 40;

/** The way round by the host, which carries it wherever it shows this page: to a phone, or to another computer. */
export function far(ticket: string, { onUnit, onNews, onEnd }: Hearer): Way {
  let isOver = false;
  let open = 0;
  /** Pictures that the server has not been told about. */
  let owed = 0;
  /** Which answer is next, and those that came before it. */
  let next = 1;
  const early = new Map<number, Heard>();

  const end = (why: string, isLost: boolean) => {
    if (isOver) return;
    isOver = true;
    onEnd(why, isLost);
  };
  const lost = (error: unknown) => end(error instanceof Error ? error.message : String(error), true);

  const ask = async () => {
    const seen = owed;
    owed = 0;
    open++;
    try {
      const heard = await call<Heard>("hear", { ticket, seen });
      open--;
      early.set(heard.number, heard);
    } catch (error) {
      return lost(error);
    }
    for (let heard; !isOver && (heard = early.get(next)); next++) {
      early.delete(next);
      for (const news of heard.news) onNews(news);
      for (const unit of heard.units) onUnit(Uint8Array.from(atob(unit), (letter) => letter.charCodeAt(0)));
      if (heard.ended !== undefined) end(heard.ended, false);
    }
    keepAsking();
  };
  const keepAsking = () => {
    while (!isOver && open < OPEN) void ask();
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
      if (isOver) return;
      if (open < OPEN) return void ask();
      // All of them went out before this was known, and may wait for what only comes after it.
      add({ seen: owed });
      owed = 0;
    },
    leave: () => {
      if (isOver) return;
      isOver = true;
      call("hear", { ticket, seen: 0, leave: true }).catch(() => {});
    },
  };
}
