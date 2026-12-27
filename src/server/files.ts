import { constants, existsSync, mkdirSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, parse } from "node:path";

const TITLES = { screenshot: "Simulator Screenshot", recording: "Simulator Screen Recording", drawing: "Drawing" };
const ENDS = { screenshot: "png", recording: "mp4", drawing: "png" };

/** What is written to them comes later, and another one may be asked for before that. */
const given = new Set<string>();

/**
 * Where a new file goes, named as Apple's Simulator names them. The agent can read it there, but macOS clears that
 * folder by and by: `keep` is for what the person wants to have.
 */
export function newFile(kind: keyof typeof TITLES, device: string, now = new Date(), end = ENDS[kind]): string {
  const folder = join(tmpdir(), "ios-simulator-captures");
  mkdirSync(folder, { recursive: true });
  const two = (number: number) => String(number).padStart(2, "0");
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(two).join("-");
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join(".");
  const name = `${TITLES[kind]} - ${device.replaceAll("/", "-")} - ${date} at ${time}`;
  for (let count = 1; ; count++) {
    const path = join(folder, `${name}${count > 1 ? ` (${count})` : ""}.${end}`);
    if (given.has(path) || existsSync(path)) continue;
    given.add(path);
    return path;
  }
}

/** Copies one of these to the person's downloads, or to the folder in SIMULATOR_FILES. Never over another file. */
export async function keep(path: string): Promise<string> {
  if (!given.has(path)) throw new Error("This was not captured here");
  const folder = process.env.SIMULATOR_FILES ?? join(homedir(), "Downloads");
  await mkdir(folder, { recursive: true });
  const { name, ext } = parse(path);
  for (let count = 1; ; count++) {
    const kept = join(folder, `${name}${count > 1 ? ` (${count})` : ""}${ext}`);
    try {
      await copyFile(path, kept, constants.COPYFILE_EXCL);
      return kept;
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
    }
  }
}
