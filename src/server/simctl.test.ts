import { expect, test } from "bun:test";

import { SlowError } from "./run";
import { iosIn, inPlaceOf, mayStillOpen, pick, wayIn } from "./simctl";

const device = (udid: string, name: string, state = "Booted") => ({ udid, name, state });

test("takes the iPhones and iPads, those that run first, and no watches or televisions", () => {
  const devices = {
    "com.apple.CoreSimulator.SimRuntime.iOS-27-3": [device("A", "iPhone Air", "Shutdown"), device("B", "iPhone 17")],
    "com.apple.CoreSimulator.SimRuntime.iOS-26-0-1": [device("C", "iPad mini")],
    "com.apple.CoreSimulator.SimRuntime.watchOS-27-0": [device("D", "Apple Watch Ultra 4")],
    "com.apple.CoreSimulator.SimRuntime.tvOS-27-0": [device("E", "Apple TV 4K")],
  };
  expect(iosIn({ devices })).toEqual([
    { id: "B", name: "iPhone 17", system: "iOS 27.3", running: true, folds: false },
    { id: "C", name: "iPad mini", system: "iOS 26.0.1", running: true, folds: false },
    { id: "A", name: "iPhone Air", system: "iOS 27.3", running: false, folds: false },
  ]);
});

test("says of what took too long to open that it may still open", () => {
  expect(() => mayStillOpen(new SlowError("openurl did not answer"))).toThrow("may still open");
  expect(() => mayStillOpen(new Error("Invalid device"))).toThrow(/^Invalid device$/);
});

test("reads which way round the simulator's own screen is, and not another that is connected", () => {
  const screen = (number: number, name: string, type: string, way: string) =>
    `    (${number}) ${name}:\n        Screen ID: ${number}\n        Name: ${name}\n        Screen Type: ${type}\n        UI Orientation: ${way}\n`;
  const others = screen(2, "TVOut", "External", "Portrait");
  expect(wayIn(others + screen(1, "LCD", "Integrated", "Landscape Left"))).toBe("landscape_left");
  expect(wayIn(others + screen(1, "LCD", "Integrated", "Ambiguous"))).toBeUndefined();
});

test("does not start a simulator beside one that runs, unless another is asked for", () => {
  const one = (id: string, running: boolean) => ({ id, name: id, system: "iOS 27.3", running, folds: false });
  const [on, off] = [one("A", true), one("B", false)];
  expect(inPlaceOf([on, off], off)).toBe(on);
  expect(inPlaceOf([on, off], off, true)).toBeUndefined();
  expect(inPlaceOf([on, off], on)).toBeUndefined();
  expect(inPlaceOf([off], off)).toBeUndefined();
});

test("puts one that runs and that no other chat is at before one that is busy", () => {
  const one = (id: string, running: boolean) => ({ id, name: id, system: "iOS 27.3", running, folds: false });
  const [first, second, off] = [one("A", true), one("C", true), one("B", false)];
  expect(inPlaceOf([first, second, off], off, false, (id) => id === "A")).toBe(second);
  expect(inPlaceOf([first, off], off, false, () => true)).toBe(first);
});

test("takes the simulator that is meant, and asks when that is not clear", () => {
  const one = (id: string, name: string, running: boolean) => ({ id, name, system: "iOS 27.3", running, folds: false });
  const all = [one("A", "iPhone 17", true), one("B", "iPhone 17e", true), one("C", "iPhone Air", false)];
  expect(pick(all, "iphone 17E").id).toBe("B");
  expect(pick(all, "C").id).toBe("C");
  expect(() => pick(all, undefined)).toThrow("Say which one");
  expect(pick(all.slice(1), undefined).id).toBe("B");
  expect(() => pick(all, "iPhone 5")).toThrow("iPhone Air");
  expect(() => pick([...all, one("D", "iPhone Air", false)], "iPhone Air")).toThrow("several");
});
