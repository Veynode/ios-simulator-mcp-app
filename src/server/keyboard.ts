/** Keys by their numbers in USB's table. */
export const KEY = { a: 4, c: 6, v: 25, z: 29, shift: 225, command: 227 };

/** Those that an agent may press by name. */
export const NAMED = {
  return: 40,
  escape: 41,
  delete: 42,
  tab: 43,
  space: 44,
  right: 79,
  left: 80,
  down: 81,
  up: 82,
} as const;

/**
 * What the keys from number 4 on write on an American keyboard, alone and with shift. A gap: nothing that is typed.
 * `\b` takes a letter away.
 */
const GAP = "\0";
const ALONE = `abcdefghijklmnopqrstuvwxyz1234567890\n${GAP}\b\t -=[]\\${GAP};'\`,./`;
const SHIFTED = `ABCDEFGHIJKLMNOPQRSTUVWXYZ!@#$%^&*()${GAP.repeat(5)}_+{}|${GAP}:"~<>?`;
const FIRST = 4;

/** A longer text would take many seconds. */
const MOST = 300;

/** The keys that write a text, those of each letter together. Undefined: it is long, or some of it is on no key. */
export function keysFor(text: string): number[][] | undefined {
  if (text.length > MOST) return undefined;
  const keys = text.split("").map((letter) => {
    if (letter === GAP) return undefined;
    const [alone, shifted] = [ALONE.indexOf(letter), SHIFTED.indexOf(letter)];
    if (alone >= 0) return [FIRST + alone];
    return shifted >= 0 ? [KEY.shift, FIRST + shifted] : undefined;
  });
  return keys.every((one) => one !== undefined) ? keys : undefined;
}
