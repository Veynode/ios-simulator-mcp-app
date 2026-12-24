import { setTimeout as sleep } from "node:timers/promises";

import { KEY, keysFor, NAMED } from "./keyboard";
import type { Link } from "./link";
import { putOnClipboard } from "./simctl";

/** Between two keys: some apps lose those that come closer together. */
const KEY_MS = 12;
/** Around a key that writes no letter: iOS takes it another way than those, and they would overtake it. */
const NAMED_MS = 60;
const LETTERLESS: number[] = [NAMED.return, NAMED.delete, NAMED.tab];

/** Writes a text where the cursor is. Answers whether it arrived. */
export async function type(id: string, link: Link, text: string): Promise<boolean> {
  const keys = keysFor(text);
  if (!keys) {
    // On no key: it is pasted.
    await putOnClipboard(id, text);
    return link.press(KEY.command, KEY.v);
  }
  for (const together of keys) {
    const isThere = LETTERLESS.includes(together[0]!)
      ? await strike(link, together[0]!)
      : await link.press(...together);
    if (!isThere) return false;
    await sleep(KEY_MS);
  }
  return true;
}

/** Presses one of `NAMED`, after what was typed before it and before what comes next. */
export async function strike(link: Link, usage: number): Promise<boolean> {
  await sleep(NAMED_MS);
  const isThere = await link.press(usage);
  await sleep(NAMED_MS);
  return isThere;
}
