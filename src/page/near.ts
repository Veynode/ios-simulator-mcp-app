import type { FromPage, ToPage } from "../messages";

/** How the screen comes to the page, and what is done there to the simulator. */
export type Way = {
  send: (message: FromPage | Blob) => void;
  /** The page is done with so many pictures more. */
  seen: (pictures: number) => void;
  leave: () => void;
};
export type Hearer = {
  onUnit: (unit: Uint8Array<ArrayBuffer>) => void;
  onNews: (news: ToPage) => void;
  /** It has ended by itself. `isLost`: nobody said so, and it may be there again soon. */
  onEnd: (why: string, isLost: boolean) => void;
};

/** How a connection ends when the server says so. Else it has gone itself. */
const SAID = new Set([1000, 1011]);
/** A browser may ask the person first whether a page may connect here, or say nothing at all. */
const REACHED_MS = 3000;

/** The straight way, to a server on this same computer. `onNone`: there is none, or the browser does not let us. */
export function near(address: string, { onUnit, onNews, onEnd }: Hearer, onNone: () => void): Way {
  let reached = false;
  let isOver = false;
  const over = (tell: () => void) => {
    if (isOver) return;
    isOver = true;
    clearTimeout(late);
    socket?.close();
    tell();
  };
  const late = setTimeout(() => over(onNone), REACHED_MS);
  let socket: WebSocket | undefined;
  try {
    socket = new WebSocket(address);
  } catch {
    // Not while whoever called still waits for the answer.
    queueMicrotask(() => over(onNone));
  }
  if (socket) {
    socket.binaryType = "arraybuffer";
    socket.addEventListener("open", () => {
      reached = true;
      clearTimeout(late);
    });
    socket.addEventListener("close", ({ code, reason }) =>
      over(reached ? () => onEnd(reason, !SAID.has(code)) : onNone),
    );
    socket.addEventListener("message", ({ data }: MessageEvent<ArrayBuffer | string>) => {
      if (isOver) return;
      if (typeof data === "string") onNews(JSON.parse(data) as ToPage);
      else onUnit(new Uint8Array(data));
    });
  }
  const send: Way["send"] = (message) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(message instanceof Blob ? message : JSON.stringify(message));
  };
  return { send, seen: (pictures) => send({ seen: pictures }), leave: () => over(() => {}) };
}
