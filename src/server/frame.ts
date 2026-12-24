import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import type { Box, Frame, SideKey } from "../messages";
import type { Engine } from "./engines";
import { run } from "./run";
import { typeOf } from "./simctl";

const CHROMES = "/Library/Developer/DeviceKit/Chrome";
const KEPT = join(homedir(), "Library/Caches/ios-simulator-mcp-app");
/** Points become so many pixels: enough for a screen of twice the density, and zoomed in. */
const SHARP = 3;
/** How wide the drawing of an edge or a corner is, where serve-sim does not say. */
const CORNER = 97;

/** What serve-sim has worked out of Xcode's drawings of a device. */
type Chrome = {
  identifier: string;
  frame: { width: number; height: number };
  body: Box;
  screen: Box;
  compositeImage: string | null;
  slice: Record<
    "topLeft" | "top" | "topRight" | "right" | "bottomRight" | "bottom" | "bottomLeft" | "left",
    string
  > | null;
  corner: { width: number; height: number } | null;
  buttons: {
    name: string;
    image: string;
    imageDown: string | null;
    onTop: boolean;
    frame: Box;
    hover: { x: number; y: number };
    usagePage: number | null;
    usage: number | null;
  }[];
};

/** A PNG to make: PDFs in their places on it, from its top left corner. */
type Drawing = { width: number; height: number; scale: number; parts: (Box & { pdf: string })[] };

/** Runs in the Mac's own `osascript`: `sips` makes PDFs into pictures too, but only blurred ones. */
const DRAW = `ObjC.import("AppKit");
function run(argv) {
  const made = JSON.parse(argv[0]).map(({ width, height, scale, parts }) => {
    const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, Math.round(width * scale), Math.round(height * scale), 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
    $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep));
    for (const { pdf, ...at } of parts) {
      const image = $.NSImage.alloc.initWithContentsOfFile(pdf);
      image.drawInRect($.NSMakeRect(at.x * scale, (height - at.y - at.height) * scale, at.width * scale, at.height * scale));
    }
    $.NSGraphicsContext.currentContext.flushGraphics;
    return ObjC.unwrap(rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).base64EncodedStringWithOptions(0));
  });
  return JSON.stringify(made);
}`;

async function draw(drawings: Drawing[]): Promise<string[]> {
  const said = await run(["/usr/bin/osascript", "-l", "JavaScript", "-e", DRAW, JSON.stringify(drawings)]);
  return (JSON.parse(said) as string[]).map((png) => `data:image/png;base64,${png}`);
}

/** A PDF says how large it is. */
async function sizeOf(pdf: string): Promise<{ width: number; height: number } | undefined> {
  const text = await readFile(pdf, "latin1");
  const box = /\/(?:Crop|Media)Box\s*\[\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s*\]/.exec(text);
  if (!box) return undefined;
  const [left, bottom, right, top] = box.slice(1).map(Number) as [number, number, number, number];
  return { width: right - left, height: top - bottom };
}

/** Where the drawings of a body go: one as large as it, or its corners and what is stretched between them. */
export function partsOf({
  body: { width, height },
  compositeImage,
  slice,
  corner,
}: Chrome): (Box & { name: string })[] {
  if (compositeImage !== null) return [{ name: compositeImage, x: 0, y: 0, width, height }];
  if (!slice) return [];
  const { width: w, height: h } = corner ?? { width: CORNER, height: CORNER };
  const [right, bottom, across, down] = [width - w, height - h, width - 2 * w, height - 2 * h];
  return [
    { name: slice.top, x: w, y: 0, width: across, height: h },
    { name: slice.bottom, x: w, y: bottom, width: across, height: h },
    { name: slice.left, x: 0, y: h, width: w, height: down },
    { name: slice.right, x: right, y: h, width: w, height: down },
    { name: slice.topLeft, x: 0, y: 0, width: w, height: h },
    { name: slice.topRight, x: right, y: 0, width: w, height: h },
    { name: slice.bottomLeft, x: 0, y: bottom, width: w, height: h },
    { name: slice.bottomRight, x: right, y: bottom, width: w, height: h },
  ];
}

/**
 * The device around a simulator's screen, from the person's own Xcode. Undefined where that has no drawing of it.
 * serve-sim takes seconds to look at them all, so each kind is kept, for as long as Xcode does not bring others.
 */
export async function frameOf(id: string, engine: Promise<Engine>): Promise<Frame | undefined> {
  const type = await typeOf(id);
  if (type === undefined) return undefined;
  const { mtimeMs } = await stat(CHROMES);
  const kept = join(KEPT, `${basename(type, ".simdevicetype")} ${Math.round(mtimeMs)}.json`);
  if (existsSync(kept)) return JSON.parse(await readFile(kept, "utf8")) as Frame;
  const frame = await read(id, type, await engine);
  if (frame) {
    await mkdir(KEPT, { recursive: true });
    await writeFile(kept, JSON.stringify(frame));
  }
  return frame;
}

async function read(id: string, type: string, { root }: Engine): Promise<Frame | undefined> {
  const listed = await fetch(`${root}/grid/api?limit=1000`);
  const { devices } = (await listed.json()) as { devices: { device: string; chrome?: Chrome | null }[] };
  const chrome = devices.find(({ device }) => device === id)?.chrome;
  if (!chrome) return undefined;
  const { body, screen } = chrome;
  const pdf = (name: string) => join(CHROMES, `${chrome.identifier}.devicechrome/Contents/Resources/${name}.pdf`);
  const whole = (name: string, { width, height }: Box): Drawing => {
    const part = { pdf: pdf(name), x: 0, y: 0, width, height };
    return { width, height, scale: SHARP, parts: [part] };
  };
  const keys = chrome.buttons.filter(({ usagePage, usage }) => usagePage !== null && usage !== null);
  const { mask, bar } = await screenOf(type);
  const barBox = bar && { x: (screen.width - bar.width) / 2, y: 0, width: bar.width, height: bar.height };

  const drawings: Drawing[] = [
    { ...body, scale: SHARP, parts: partsOf(chrome).map(({ name, ...box }) => ({ ...box, pdf: pdf(name) })) },
    ...keys.flatMap((key) => [whole(key.image, key.frame), whole(key.imageDown ?? key.image, key.frame)]),
    ...(mask ? [{ ...screen, scale: SHARP, parts: [{ ...screen, x: 0, y: 0, pdf: mask }] }] : []),
    ...(bar && barBox ? [{ ...barBox, scale: SHARP, parts: [{ ...barBox, x: 0, pdf: bar.pdf }] }] : []),
  ];
  const [bodyImage = "", ...images] = await draw(drawings);
  const drawn = keys.map((key, i): SideKey => {
    const { name, onTop, frame, hover: out } = key;
    const [image = "", pressed] = images.slice(2 * i, 2 * i + 2);
    return { name, onTop, out, ...frame, image, pressed, page: key.usagePage!, usage: key.usage! };
  });
  const rest = images.slice(2 * keys.length);
  return {
    ...chrome.frame,
    body: { ...body, image: bodyImage },
    screen,
    mask: mask === undefined ? undefined : rest.shift(),
    bar: barBox ? { ...barBox, image: rest.shift() ?? "" } : undefined,
    keys: drawn,
  };
}

/** What Xcode has of the screen itself: its shape, and what the cameras cover. */
async function screenOf(type: string) {
  const resources = join(type, "Contents/Resources");
  const profile = await run(["/usr/bin/plutil", "-convert", "xml1", "-o", "-", join(resources, "profile.plist")]);
  const file = async (key: string) => {
    const name = new RegExp(`<key>${key}</key>\\s*<string>([\\w-]+)</string>`).exec(profile)?.[1];
    const path = name === undefined ? undefined : join(resources, `${name}.pdf`);
    return path !== undefined && existsSync(path) ? path : undefined;
  };
  const [mask, bar] = await Promise.all([file("framebufferMask"), file("sensorBarImage")]);
  const size = bar && (await sizeOf(bar));
  return { mask, bar: bar && size && { pdf: bar, ...size } };
}
