/**
 * Which device this tab is for. All tabs share one server, which remembers only the last one that any chat used. So a
 * tab keeps its own with the host, and takes it over that.
 */
export class Own {
  id: string | undefined;
  /** It was kept, or the person chose it: the call that brought the page is older than that. */
  private isSettled = false;

  constructor(private readonly keep: (state: { device: string }) => void) {}

  /** What the host has kept of this tab, once at the beginning. */
  restore(state: unknown): void {
    const device = (state as { device?: unknown } | null | undefined)?.device;
    if (typeof device !== "string") return;
    this.id = device;
    this.isSettled = true;
  }

  /** The agent's call that brought the page has ended. True: the page is for another one than it was. */
  brought(result: unknown): boolean {
    const told = (result as { structuredContent?: { shown?: unknown } } | undefined)?.structuredContent?.shown;
    if (this.isSettled || typeof told !== "string" || told === this.id) return false;
    this.show(told);
    return true;
  }

  /** The person chose it, maybe while the agent's call still runs. */
  choose(id: string): void {
    this.isSettled = true;
    this.show(id);
  }

  /** The page shows this one now. */
  show(id: string): void {
    if (id === this.id) return;
    this.id = id;
    this.keep({ device: id });
  }
}
