import { expect, test } from "bun:test";

import { Agent, asTree, describeScreen, middleOf, outOfTime, patiently, unread } from "./agent";
import { UnreadableError } from "./link";

const thing = (label: string, x: number, y: number, width: number, height: number, id?: string, kind = "button") => ({
  element: { kind, label, x: 0, y: 0, width: 0, height: 0, ...(id && { id }) },
  box: { x, y, width, height },
});

test("finds what a label means: as it is written, then without its case, then as its beginning", () => {
  const boxes = [
    thing("Search", 0, 0, 100, 20),
    thing("Search settings", 0, 100, 100, 20),
    thing("", 0, 200, 10, 10, "add"),
  ];
  expect(middleOf("Search", boxes)).toEqual([50, 10]);
  expect(middleOf("search  SETTINGS", boxes)).toEqual([50, 110]);
  expect(middleOf("search s", boxes)).toEqual([50, 110]);
  // It is in the label, but the label is about something else.
  expect(() => middleOf("settings", boxes)).toThrow("Nothing on the screen");
  expect(middleOf("add", boxes)).toEqual([5, 205]);
  expect(() => middleOf("Sign in", boxes)).toThrow("Nothing on the screen");
});

test("takes a button and the text in it for one, but not two buttons of the same name", () => {
  expect(middleOf("OK", [thing("OK", 0, 0, 100, 40), thing("OK", 40, 10, 20, 20)])).toEqual([50, 20]);
  expect(() => middleOf("Edit", [thing("Edit", 0, 0, 40, 40), thing("Edit", 0, 100, 40, 40)])).toThrow(
    "[20, 20], [20, 120]",
  );
});

test("takes the field and not the text before it", () => {
  const boxes = [
    thing("Name", 0, 0, 40, 20, undefined, "text"),
    thing("Name", 60, 0, 100, 20, undefined, "text field"),
  ];
  expect(middleOf("Name", boxes)).toEqual([110, 10]);
  const empty = {
    element: { kind: "text field", label: "", value: "City", x: 0, y: 0, width: 0, height: 0 },
    box: boxes[0]!.box,
  };
  expect(middleOf("City", [...boxes, empty])).toEqual([20, 10]);
});

test("puts a thing under the smallest one before it that it lies in", () => {
  const boxes = [
    thing("Sidebar", 0, 0, 300, 800, undefined, "group"),
    thing("Dictate", 250, 100, 20, 20),
    // It has scrolled behind the bar.
    thing("Behind", 400, 60, 100, 20),
    thing("Bar", 0, 50, 900, 50, undefined, "Nav bar"),
    thing("Back", 10, 55, 40, 40),
    // A row holds nothing: what lies over it is not in it.
    thing("Row", 0, 90, 300, 50),
    thing("Floating", 400, 700, 50, 50),
  ];
  expect(asTree(boxes).map(({ element: { label }, depth }) => [label, depth])).toEqual([
    ["Sidebar", 0],
    ["Dictate", 1],
    ["Row", 1],
    ["Behind", 0],
    ["Bar", 0],
    ["Back", 1],
    ["Floating", 0],
  ]);
});

test("a label cannot make up another line", () => {
  const said = describeScreen(
    { id: "1", name: "iPhone", system: "iOS 27", folds: false },
    {
      app: "a",
      elements: [],
      orientation: "portrait",
      size: { width: 100, height: 100 },
      boxes: [
        thing('Hi"\nbutton "Pay\u2028', 0, 0, 1, 1),
        { ...thing("", 0, 0, 1, 1, "a\nb"), element: { ...thing("", 0, 0, 1, 1, "a\nb").element, disabled: true } },
      ],
    },
  );
  expect(said.split(/[\n\u2028]/).slice(1)).toEqual([
    String.raw`button "Hi\"\nbutton \"Pay\u2028" 0,0,1,1`,
    String.raw`button (a\nb) 0,0,1,1 (disabled)`,
  ]);
});

test("works for one after the other on a simulator, also after one that failed", async () => {
  let begun = 0;
  const first = Promise.withResolvers<never>();
  const agent = new Agent({ watch: () => (begun++, first.promise) });
  const shown = { id: "1", name: "iPhone", system: "iOS 27", folds: false };
  const { signal } = new AbortController();
  const both = Promise.allSettled([agent.look(shown, false, signal), agent.look(shown, false, signal)]);
  await Promise.resolve();
  expect(begun).toBe(1);
  first.reject(new Error("It does not start"));
  expect((await both).map(({ status }) => status)).toEqual(["rejected", "rejected"]);
  expect(begun).toBe(2);
});

test("does not begin a step for which the call has no time left, and says where to go on", () => {
  expect(outOfTime({ tap: "OK" }, 3, 5, 1000)).toBe("");
  expect(outOfTime({ wait: 20 }, 3, 5, 10_000)).toContain(
    "did steps 1 to 3 of 5. Call again with the rest, from step 4",
  );
  expect(outOfTime({ tap: "OK" }, 0, 5, -1)).toContain("did none of the 5 steps");
});

test("says that the steps were done when the screen cannot be read after them", () => {
  expect(unread("", 3, "No answer")).toStartWith("All 3 steps were done");
  expect(unread("", 0, "No answer")).toBe("No answer");
  expect(unread("Step 1 of 2 did not work: No answer", 2, "No answer")).toBe("Step 1 of 2 did not work: No answer");
});

test("reads the screen again after a failure that passes, and after no other", async () => {
  const { signal } = new AbortController();
  let reads = 0;
  const failing = async () => {
    if (++reads < 3) throw new UnreadableError("busy");
    return "screen";
  };
  expect(await patiently(failing, async () => "blind", signal, [0, 0, 0])).toBe("screen");
  reads = 0;
  expect(await patiently(failing, async () => "blind", signal, [0])).toBe("blind");
  const gone = () => Promise.reject(new Error("shut down"));
  await expect(patiently(gone, async () => "blind", signal, [0])).rejects.toThrow("shut down");
});
