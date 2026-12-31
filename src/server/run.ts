import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";

const TIMEOUT_MS = 20_000;

/** What is worth reading of what a program said when it failed: `simctl` puts the numbers of its errors around it. */
export const reasonIn = (wrong: string): string =>
  wrong
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^Unhandled error|\(domain=\S+, code=-?\d+\):$/.test(line))
    .slice(0, 3)
    .join(" ");

/** It was ended because it took too long. */
export class SlowError extends Error {}

/** Runs a program of the Mac or of Xcode, with fixed arguments and never through a shell. */
export async function run(command: string[], timeout = TIMEOUT_MS, input = ""): Promise<string> {
  // Without this, `simctl pbcopy` takes a text for something else than UTF-8.
  const env = { ...process.env, LC_ALL: "en_US.UTF-8" };
  const child = spawn(command[0]!, command.slice(1), { env, timeout });
  // It may end before it has read all of it.
  child.stdin.on("error", () => {}).end(input);
  const [[code], said, wrong] = await Promise.all([once(child, "close"), text(child.stdout), text(child.stderr)]);
  if (code !== 0) {
    const what = command.slice(0, 3).join(" ");
    if (child.killed) throw new SlowError(`${what} did not answer in ${timeout / 1000} seconds`);
    throw new Error(reasonIn(wrong) || `${what} did not work`);
  }
  return said;
}
