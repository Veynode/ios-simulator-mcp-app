import { existsSync } from "node:fs";
import { resolve } from "node:path";

import type { Orientation, Simulator } from "../messages";
import { noSimulator, whyNoSimctl } from "./missing";
import { run, SlowError } from "./run";

type Listed = {
  devices: Record<
    string,
    { udid: string; name: string; state: string; isAvailable?: boolean; deviceTypeIdentifier?: string }[]
  >;
};

/** A cold one takes a while, and the first start of a new one longer. */
const START_MS = 180_000;
const INSTALL_MS = 120_000;
/** A busy Mac needs long to open something, and a call of `act` has to end. */
const OPEN_MS = 30_000;
/** 1: Xcode 27's own way to touch a simulator is on, and the one that serve-sim uses is cut off. */
const DEAF = "com.apple.coredevice.dtuhidd.active";

const simctlWithin = (timeout: number | undefined, ...args: string[]) =>
  run(["/usr/bin/xcrun", "simctl", ...args], timeout).catch(async (error: Error) => {
    throw whyNoSimctl(error.message, await xcode(), process.platform === "darwin") ?? error;
  });
const simctl = (...args: string[]) => simctlWithin(undefined, ...args);

/** What was ended for taking too long may have been taken on by the simulator all the same. */
export const mayStillOpen = (error: unknown): never => {
  if (!(error instanceof SlowError)) throw error;
  throw new Error(`${error.message}. It may still open: look before you try again`, { cause: error });
};

/** Where Xcode is, whether it is chosen or not. A Mac may not have it in its index. */
async function xcode(): Promise<string | undefined> {
  const usual = "/Applications/Xcode.app";
  if (existsSync(usual)) return usual;
  const found = await run(["/usr/bin/mdfind", "kMDItemCFBundleIdentifier == 'com.apple.dt.Xcode'"]).catch(() => "");
  return found.split("\n").find((path) => existsSync(path));
}

/** The iPhones and iPads there are, as `simctl list --json` has them, those that run first. */
export function iosIn({ devices }: Listed): Simulator[] {
  const all = Object.entries(devices).flatMap(([runtime, those]) => {
    const version = /\.iOS-(\d+(?:-\d+)*)$/.exec(runtime)?.[1];
    if (version === undefined) return [];
    return those
      .filter(({ isAvailable }) => isAvailable !== false)
      .map(({ udid, name, state, deviceTypeIdentifier }) => ({
        id: udid,
        name,
        system: `iOS ${version.replaceAll("-", ".")}`,
        running: state === "Booted",
        folds: deviceTypeIdentifier?.endsWith(".iPhone-Duo") ?? false,
      }));
  });
  return all.toSorted((a, b) => Number(b.running) - Number(a.running));
}

export async function simulators(): Promise<Simulator[]> {
  const all = iosIn(JSON.parse(await simctl("list", "devices", "--json")) as Listed);
  if (all.length === 0) throw noSimulator();
  return all;
}

/** By its name or id, else the only one that runs: with several, the one used last may be that of another chat. */
export function pick(all: Simulator[], wanted: string | undefined): Simulator {
  const on = all.filter(({ running }) => running);
  if (wanted === undefined) {
    const [one] = on;
    if (one && on.length === 1) return one;
    const names = on.map(({ name, id }) => `${name} (${id})`).join(", ");
    throw new Error(
      names
        ? `Several run, and some may be in use by others. Say which one with \`device\`: ${names}`
        : "No simulator runs. The tool `simulator` with a device starts one",
    );
  }
  const same = all.filter(({ id, name }) => id === wanted.toUpperCase() || name.toLowerCase() === wanted.toLowerCase());
  // Those that run are first.
  const [one, other] = same;
  if (!one) throw new Error(`There is no simulator “${wanted}”. There are: ${all.map(({ name }) => name).join(", ")}`);
  if (other && one.running === other.running)
    throw new Error(`There are several: ${same.map(({ system, id }) => `${system} (${id})`).join(", ")}`);
  return one;
}

/**
 * The one that runs already, where `wanted` would be started beside it unasked: each takes much of the computer. Rather
 * one that is not `busy`.
 */
export function inPlaceOf(
  all: Simulator[],
  wanted: Simulator,
  another = false,
  busy: (id: string) => boolean = () => false,
): Simulator | undefined {
  if (another || wanted.running) return undefined;
  const on = all.filter(({ running }) => running);
  return on.find(({ id }) => !busy(id)) ?? on[0];
}

export async function start(id: string): Promise<void> {
  // It waits until the Home Screen is there, and starts one that does not run.
  await run(["/usr/bin/xcrun", "simctl", "bootstatus", id, "-b"], START_MS);
}

/** It stays the same, and a Mac that is busy needs seconds to say it. */
const types = new Map<string, string>();

/** Where Xcode keeps what it knows of this kind of device. */
export async function typeOf(id: string): Promise<string | undefined> {
  const known = types.get(id);
  if (known !== undefined) return known;
  type Types = { devicetypes: { identifier: string; bundlePath: string }[] };
  const { devices, devicetypes } = JSON.parse(await simctl("list", "--json")) as Listed & Types;
  const own = Object.values(devices)
    .flat()
    .find(({ udid }) => udid === id);
  const type = devicetypes.find(({ identifier }) => identifier === own?.deviceTypeIdentifier)?.bundlePath;
  if (type !== undefined) types.set(id, type);
  return type;
}

/** Whether touches do not reach it. */
export const isDeaf = async (id: string): Promise<boolean> =>
  (await simctl("spawn", id, "notifyutil", "-g", DEAF)).trim() === `${DEAF} 1`;

/** Touches reach it again. Its Home Screen starts anew, and every app in it ends. */
export async function reconnect(id: string): Promise<void> {
  // In this order: what starts anew reads it.
  await simctl("spawn", id, "notifyutil", "-s", DEAF, "0");
  await simctl("spawn", id, "launchctl", "kickstart", "-k", "system/com.apple.backboardd");
}

/** From light to dark, or back. */
export async function changeAppearance(id: string): Promise<void> {
  const now = (await simctl("ui", id, "appearance")).trim();
  await simctl("ui", id, "appearance", now === "dark" ? "light" : "dark");
}

export const screenshot = (id: string, path: string, display: string) =>
  simctl("io", id, "screenshot", "--type=png", `--display=${display}`, path);

const WAYS: Record<string, Orientation> = {
  Portrait: "portrait",
  "Portrait Upside Down": "portrait_upside_down",
  "Landscape Left": "landscape_left",
  "Landscape Right": "landscape_right",
};

/** Which way round its own screen is, as `simctl io enumerate` tells of all that are connected to it. */
export function wayIn(told: string): Orientation | undefined {
  const own = told.split(/(?=^\s*\(\d+\)[^\n]*:$)/m).find((screen) => /^\s*Screen Type: Integrated$/m.test(screen));
  return WAYS[/^\s*UI Orientation: (.+)$/m.exec(own ?? "")?.[1] ?? ""];
}

export const orientationOf = async (id: string) => wayIn(await simctl("io", id, "enumerate"));

/** An address, or an app: by its id, or by where it was built, and then it is installed first. Gives the app's id. */
export async function open(id: string, what: string): Promise<string | undefined> {
  // An app's id may end like that too.
  if (/\.app\/?$/.test(what) && (what.includes("/") || existsSync(what))) {
    const built = resolve(what);
    await run(["/usr/bin/xcrun", "simctl", "install", id, built], INSTALL_MS);
    const said = await run(["/usr/bin/plutil", "-extract", "CFBundleIdentifier", "raw", `${built}/Info.plist`]);
    const app = said.trim();
    await simctlWithin(OPEN_MS, "launch", "--terminate-running-process", id, app).catch(mayStillOpen);
    return app;
  }
  const isAddress = what.includes(":");
  await simctlWithin(OPEN_MS, isAddress ? "openurl" : "launch", id, what).catch(mayStillOpen);
  return isAddress ? undefined : what;
}

/** What the simulator's own clipboard has then. */
export const putOnClipboard = (id: string, text: string) =>
  run(["/usr/bin/xcrun", "simctl", "pbcopy", id], undefined, text);

/** The clipboard of the Mac goes to the simulator, or the other way. */
export const giveClipboard = (id: string) => simctl("pbsync", "host", id);
export const takeClipboard = (id: string) => simctl("pbsync", id, "host");
