import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Its package lets nobody name the program itself, which is beside this. */
const PROGRAM = join(dirname(fileURLToPath(import.meta.resolve("serve-sim/middleware"))), "serve-sim.js");
const KEEPER = fileURLToPath(new URL("keeper.js", import.meta.url));
const START_MS = 60_000;
/** One that nobody watches this long ends. The next one takes a second or more to start, and an agent thinks between. */
const IDLE_MS = 60_000;
const END_MS = 1500;

type Child = ChildProcessWithoutNullStreams;
/** Where serve-sim is: all of it, and what is about this one simulator. */
export type Engine = { root: string; helper: string };
type Running = {
  child: Promise<Child>;
  engine: Promise<Engine>;
  watchers: number;
  isReady?: boolean;
  idle?: NodeJS.Timeout;
};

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

  /** It is there already, and with it its simulator: it ends with that. */
  has(id: string): boolean {
    return this.#running.get(id)?.isReady ?? false;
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
    clearTimeout(running.idle);
    await running.child.then(stop, () => {});
  }

  #start(id: string): Running {
    const port = freePort();
    const child = port.then((at) => this.#spawn(id, at));
    const engine = child.then(async (starting) => {
      await started(starting);
      const root = `http://127.0.0.1:${await port}`;
      return { root, helper: `${root}/helper/${id}` };
    });
    const running: Running = { child, engine, watchers: 0 };
    // Who watches hears of it.
    engine.then(
      async () => {
        running.isReady = true;
        await ended(await child);
        await this.#drop(id, running);
      },
      () => this.#drop(id, running),
    );
    this.#running.set(id, running);
    return running;
  }

  #spawn(id: string, port: number): Child {
    // Not with `--no-preview`: that ends whatever program it finds on its port. Like this it gives up instead.
    const options = ["--host", "127.0.0.1", "--port", String(port), "--exit-on-simulator-shutdown"];
    return spawn(process.execPath, ["--import", KEEPER, PROGRAM, id, ...options], {
      env: { ...process.env, TMPDIR: this.#folder },
    });
  }
}

async function freePort(): Promise<number> {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address() as AddressInfo;
  await new Promise((closed) => listener.close(closed));
  return port;
}

/** It says its address when it is there. What it says later is read too, or it would wait for that. */
function started(child: Child): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const late = setTimeout(() => reject(new Error("The simulator's screen does not start")), START_MS);
  let said = "";
  let wrong = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    said = (said + text).slice(-1000);
    if (said.includes("- Local:")) resolve();
  });
  child.stderr.setEncoding("utf8").on("data", (text: string) => void (wrong = (wrong + text).slice(-1000)));
  child.once("error", reject);
  child.once("close", () => reject(new Error(wrong.trim().split("\n").at(-1) || "The simulator's screen has ended")));
  return promise.finally(() => clearTimeout(late));
}

const hasEnded = (child: Child) => child.pid === undefined || child.exitCode !== null || child.signalCode !== null;

const ended = async (child: Child): Promise<unknown> => hasEnded(child) || once(child, "exit");

async function stop(child: Child): Promise<void> {
  if (hasEnded(child)) return;
  child.kill();
  const late = setTimeout(() => child.kill("SIGKILL"), END_MS);
  await ended(child);
  clearTimeout(late);
}
