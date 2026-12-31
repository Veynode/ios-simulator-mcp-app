/**
 * Which chat last did something on a device. The chats share this one process and the devices, and an agent cannot
 * know of the others. Veynode says whose a call is; another host says nothing, and then nothing is told.
 */
const STILL_MS = 5 * 60_000;

export const chatIn = (meta: Record<string, unknown> | undefined): string | undefined => {
  const chat = meta?.["veynode/chat"];
  return typeof chat === "string" ? chat : undefined;
};

export class InUse {
  readonly #last = new Map<string, { chat: string; at: number }>();

  /** `chat` does something on it now. */
  take(id: string, chat: string | undefined): void {
    if (chat !== undefined) this.#last.set(id, { chat, at: Date.now() });
  }

  /** It was shut down: what was done on it before is over. */
  forget(id: string): void {
    this.#last.delete(id);
  }

  /** When another chat than this one did, if that is not long ago. */
  since(id: string, chat: string | undefined): string | undefined {
    const last = this.#last.get(id);
    if (chat === undefined || !last || last.chat === chat) return undefined;
    const ago = Date.now() - last.at;
    if (ago >= STILL_MS) return undefined;
    const minutes = Math.floor(ago / 60_000);
    return minutes === 0 ? "less than a minute ago" : `${minutes} min ago`;
  }

  /** The line before an answer about this one. */
  warning(id: string, name: string, chat: string | undefined): string {
    const since = this.since(id, chat);
    if (since === undefined) return "";
    return `Another chat used ${name} ${since} and may still be at work on it: each of you changes what the other sees. Before you go on there, take another device or ask the person.\n`;
  }
}
