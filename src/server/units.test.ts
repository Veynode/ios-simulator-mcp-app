import { expect, test } from "bun:test";

import { Units } from "./units";

const unit = (...data: number[]) => [0, 0, 0, data.length, ...data];

test("gives each unit once it is whole, wherever the stream is cut", () => {
  const stream = Uint8Array.from([...unit(1, 100, 0, 51), ...unit(2, 7), ...unit(3, 8, 9)]);
  const whole = [
    [1, 100, 0, 51],
    [2, 7],
    [3, 8, 9],
  ];
  for (let size = 1; size <= stream.length; size++) {
    const units = new Units();
    const given: number[][] = [];
    for (let at = 0; at < stream.length; at += size)
      given.push(...units.take(stream.slice(at, at + size)).map((one) => [...one]));
    expect(given).toEqual(whole);
  }
});
