import { expect, test } from "bun:test";

import { Own } from "./own";

const result = (shown: string) => ({ structuredContent: { shown } });

test("a tab is for what its call says, until it has one of its own that was kept", () => {
  const kept: string[] = [];
  const fresh = new Own(({ device }) => kept.push(device));
  fresh.restore(null);
  // What it happens to show before the call ends does not count.
  fresh.show("other");
  expect(fresh.brought(result("phone"))).toBe(true);
  expect(fresh.brought(result("phone"))).toBe(false);
  fresh.show("tablet");
  expect(kept).toEqual(["other", "phone", "tablet"]);

  const again = new Own(() => {});
  again.restore({ device: "tablet" });
  expect(again.brought(result("phone"))).toBe(false);
  expect(again.id).toBe("tablet");
});

test("what the person chose stays when the agent's call ends only then", () => {
  const own = new Own(() => {});
  own.show("phone");
  own.choose("tablet");
  expect(own.brought(result("phone"))).toBe(false);
  expect(own.id).toBe("tablet");
});
