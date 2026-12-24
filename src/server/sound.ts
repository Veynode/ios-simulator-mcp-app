import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { run } from "./run";
import { Units } from "./units";

const PROGRAM = fileURLToPath(new URL("../../native/sound", import.meta.url));
/** What it ends with when macOS does not let it. */
const NOT_ALLOWED = 3;

/** The process that all programs of a simulator come from. */
async function launchdOf(id: string): Promise<string> {
  const all = await run(["ps", "-Axo", "pid=,command="]);
  const line = all.split("\n").find((one) => one.includes("launchd_sim ") && one.includes(id));
  if (!line) throw new Error("The simulator does not run");
  return line.trim().split(" ")[0]!;
}

/** What a simulator plays, in pieces of Opus, until the signal. Meanwhile the Mac itself is silent about it. */
export async function* soundOf(id: string, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  const child = spawn(PROGRAM, [await launchdOf(id)]);
  const ended = once(child, "close") as Promise<[number | null]>;
  const wrong = text(child.stderr);
  // It ends once nobody holds its input.
  const end = () => child.stdin.end();
  child.stdin.on("error", () => {});
  signal.addEventListener("abort", end);
  if (signal.aborted) end();
  try {
    const units = new Units();
    for await (const part of child.stdout) yield* units.take(part as Buffer);
    const [code] = await ended;
    if (signal.aborted) return;
    throw new Error(
      code === NOT_ALLOWED
        ? "macOS does not let this record sound. System Settings, Privacy & Security, Screen & System Audio Recording allows it"
        : (await wrong).trim() || "The sound has ended",
    );
  } finally {
    signal.removeEventListener("abort", end);
    end();
  }
}
