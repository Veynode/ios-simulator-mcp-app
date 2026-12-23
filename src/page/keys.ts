const range = (first: number, codes: string[]) => codes.map((code, i) => [code, first + i] as const);
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => `Key${letter}`);
const digits = "1234567890".split("").map((digit) => `Digit${digit}`);

/** A browser's names for the keys of a keyboard, and their numbers in USB's table of them. */
const USAGES = new Map<string, number>([
  ...range(0x04, letters),
  ...range(0x1e, digits),
  ...range(0x28, ["Enter", "Escape", "Backspace", "Tab", "Space", "Minus", "Equal", "BracketLeft", "BracketRight"]),
  ...range(0x31, ["Backslash", "IntlHash", "Semicolon", "Quote", "Backquote", "Comma", "Period", "Slash", "CapsLock"]),
  ...range(0x4a, ["Home", "PageUp", "Delete", "End", "PageDown", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]),
  ["IntlBackslash", 0x64],
  ...range(0xe0, ["ControlLeft", "ShiftLeft", "AltLeft", "MetaLeft"]),
  ...range(0xe4, ["ControlRight", "ShiftRight", "AltRight", "MetaRight"]),
]);

export const usageOf = (code: string): number | undefined => USAGES.get(code);
