import { z } from "zod";

import { DEEDS, EDGE, type FromPage, POSES } from "../messages";

const phase = z.enum(["begin", "move", "end"]);
// A finger may leave the picture, and has to be lifted there too.
const part = z.number();
const whole = z.int32().min(0);
const side = z.enum(["down", "up"]);

/** Of the pictures that a page wants, their longer side. */
export const LONGEST = z.int32().min(160).max(8192);

const FROM_PAGE: z.ZodType<FromPage> = z.union([
  z.strictObject({ touch: phase, x: part, y: part, edge: z.enum(EDGE) }),
  z.strictObject({ fingers: phase, x1: part, y1: part, x2: part, y2: part }),
  z.strictObject({ key: side, usage: whole }),
  z.strictObject({ side, page: whole, usage: whole }),
  z.strictObject({ turn: z.enum(["portrait", "landscape_left", "portrait_upside_down", "landscape_right"]) }),
  z.strictObject({ fold: z.enum(POSES) }),
  z.strictObject({ do: z.enum(DEEDS) }),
  z.strictObject({ keep: z.string().max(4096) }),
  z.strictObject({ text: z.string().min(1).max(10_000) }),
  z.strictObject({ seen: whole }),
  z.strictObject({ longest: LONGEST }),
]);

/** What a page says, or nothing if it is none of what it can say. */
export const fromPage = (said: unknown): FromPage | undefined => FROM_PAGE.safeParse(said).data;

/** As it comes on a connection of the page's own. */
export function fromText(message: string): FromPage | undefined {
  try {
    return fromPage(JSON.parse(message));
  } catch {
    return undefined;
  }
}
