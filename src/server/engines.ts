import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Its package lets nobody name the program itself, which is beside this. */
const PROGRAM = join(dirname(fileURLToPath(import.meta.resolve("serve-sim/middleware"))), "serve-sim.js");
const KEEPER = fileURLToPath(new URL("keeper.ts", import.meta.url));
const START_MS = 60_000;
/** One that nobody watches this long ends. The next one takes a second or more to start, and an agent thinks between. */
const IDLE_MS = 60_000;
const END_MS = 1500;

type Child = Bun.Subprocess<"pipe", "pipe", "pipe">;
/** Where serve-sim is: all of it, and what is about this one simulator. */
export type Engine = { root: string; helper: string };
type Running = { child: Child; engine: Promise<Engine>; watchers: number; idle?: Timer };

/** serve-sim, once for each simulator that is watched. */
export class Engines {
  readonly #running = new Map<string, Running>();
  /** What serve-sim keeps there it would share with one that the person has started. */
  readonly #folder = mkdtempSync(join(tmpdir(), "ios-simulator-"));

  /** `leave`: this one does not watch it any more. */
  async watch(id: string): Promise<{ engine: Engine; leave: () => void }> {
    const running = this.#running.get(id) ?? this.#start(id);
    running.watchers++;
    clearTimeout(running.idle);
    const leave = () => {
      if (--running.watchers === 0) running.idle = setTimeout(() => void this.#drop(id, running), IDLE_MS);
    };
    try {
      return { engine: await running.engine, leave };
    } catch (error) {
      leave();
      throw error;
    }
  }

  /** Who watches it has to ask again. */
  async end(id: string): Promise<void> {
    const running = this.#running.get(id);
    if (running) await this.#drop(id, running);
  }

  async close(): Promise<void> {
    await Promise.all([...this.#running.keys()].map((id) => this.end(id)));
    rmSync(this.#folder, { recursive: true, force: true });
  }

  /** Whoever asks from now on gets another one. */
  async #drop(id: string, running: Running): Promise<void> {
    if (this.#running.get(id) === running) this.#running.delete(id);
    await stop(running.child);
  }

  #start(id: string): Running {
    const port = freePort();
    // Not with `--no-preview`: that ends whatever program it finds on its port. Like this it gives up instead.
    const options = ["--host", "127.0.0.1", "--port", String(port), "--exit-on-simulator-shutdown"];
    const child = Bun.spawn([process.execPath, "--preload", KEEPER, PROGRAM, id, ...options], {
      env: { ...process.env, TMPDIR: this.#folder },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      onExit: (ended) => {
        clearTimeout(running.idle);
        if (this.#running.get(id)?.child === ended) this.#running.delete(id);
      },
    });
    const root = `http://127.0.0.1:${port}`;
    const engine = started(child).then(() => ({ root, helper: `${root}/helper/${id}` }));
    const running: Running = { child, engine, watchers: 0 };
    // Who watches hears of it.
    engine.catch(() => child.kill());
    this.#running.set(id, running);
    return running;
  }
}

function freePort(): number {
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data: () => {} } });
  const { port } = listener;
  listener.stop(true);
  return port;
}

/** It says its address when it is there. What it says later is read too, or it would wait for that. */
function started(child: Child): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const late = setTimeout(() => reject(new Error("The simulator's screen does not start")), START_MS);
  let said = "";
  let wrong = "";
  void read(child.stdout, (text) => {
    said = (said + text).slice(-1000);
    if (said.includes("- Local:")) resolve();
  });
  const heard = read(child.stderr, (text) => void (wrong = (wrong + text).slice(-1000)));
  void child.exited.then(async () => {
    await heard;
    reject(new Error(wrong.trim().split("\n").at(-1) || "The simulator's screen has ended"));
  });
  return promise.finally(() => clearTimeout(late));
}

async function read(from: ReadableStream<Uint8Array>, hear: (text: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  for await (const part of from) hear(decoder.decode(part, { stream: true }));
}

async function stop(child: Child): Promise<void> {
  child.kill();
  const late = setTimeout(() => child.kill("SIGKILL"), END_MS);
  await child.exited;
  clearTimeout(late);
}
