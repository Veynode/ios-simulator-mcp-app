import { expect, test } from "bun:test";

import { fromText } from "./from-page";

test("takes only what a page can say", () => {
  expect(fromText('{"touch":"end","x":-0.2,"y":1.5,"edge":0}')).toEqual({ touch: "end", x: -0.2, y: 1.5, edge: 0 });
  expect(fromText('{"do":"home"}')).toEqual({ do: "home" });
  for (const wrong of ["{", "null", "5", "[]", "{}", '{"do":"constructor"}', '{"turn":"around"}', '{"seen":-1}'])
    expect(fromText(wrong)).toBeUndefined();
});
