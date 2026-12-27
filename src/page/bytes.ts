/** Not every browser has it. */
const quick: { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> } = Uint8Array;
/** From base64. It is done with each picture. */
export function bytesOf(text: string): Uint8Array<ArrayBuffer> {
  const whole = quick.fromBase64?.(text);
  if (whole) return whole;
  const letters = atob(text);
  const bytes = new Uint8Array(letters.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = letters.charCodeAt(i);
  return bytes;
}
