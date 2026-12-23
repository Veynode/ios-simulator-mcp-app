/**
 * Parts serve-sim's stream into its units. Each has its length in front, in four bytes, and then a byte for its kind
 * (`UNIT`) and the data. They come cut anywhere.
 */
export class Units {
  #parts: Uint8Array[] = [];
  #size = 0;

  /** The units that are whole now, with their kind. */
  take(part: Uint8Array): Uint8Array[] {
    this.#parts.push(part);
    this.#size += part.length;
    const units: Uint8Array[] = [];
    for (;;) {
      const head = this.#peek(4);
      if (!head) return units;
      const length = new DataView(head.buffer, head.byteOffset).getUint32(0);
      const whole = this.#peek(4 + length);
      if (!whole) return units;
      units.push(whole.slice(4, 4 + length));
      this.#parts = [whole.subarray(4 + length)];
      this.#size -= 4 + length;
    }
  }

  /** All there is, once that is so many bytes. Parts are only put together then: a picture has many. */
  #peek(bytes: number): Uint8Array | undefined {
    if (this.#size < bytes) return undefined;
    if (this.#parts.length > 1) {
      const all = new Uint8Array(this.#size);
      let at = 0;
      for (const part of this.#parts) {
        all.set(part, at);
        at += part.length;
      }
      this.#parts = [all];
    }
    return this.#parts[0];
  }
}
