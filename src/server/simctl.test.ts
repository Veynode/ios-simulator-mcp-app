import { expect, test } from "bun:test";

import { iosIn, pick, wayIn } from "./simctl";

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

test("reads which way round the simulator's own screen is, and not another that is connected", () => {
  const screen = (number: number, name: string, type: string, way: string) =>
    `    (${number}) ${name}:\n        Screen ID: ${number}\n        Name: ${name}\n        Screen Type: ${type}\n        UI Orientation: ${way}\n`;
  const others = screen(2, "TVOut", "External", "Portrait");
  expect(wayIn(others + screen(1, "LCD", "Integrated", "Landscape Left"))).toBe("landscape_left");
  expect(wayIn(others + screen(1, "LCD", "Integrated", "Ambiguous"))).toBeUndefined();
});

test("takes the simulator that is meant, and asks when that is not clear", () => {
  const one = (id: string, name: string, running: boolean) => ({ id, name, system: "iOS 27.3", running, folds: false });
  const all = [one("A", "iPhone 17", true), one("B", "iPhone 17e", true), one("C", "iPhone Air", false)];
  expect(pick(all, "iphone 17E", undefined).id).toBe("B");
  expect(pick(all, "C", "A").id).toBe("C");
  expect(pick(all, undefined, "B").id).toBe("B");
  // It was used last, and is off now.
  expect(() => pick(all, undefined, "C")).toThrow("Say which one");
  expect(pick(all.slice(1), undefined, undefined).id).toBe("B");
  expect(() => pick(all, "iPhone 5", undefined)).toThrow("iPhone Air");
  expect(() => pick([...all, one("D", "iPhone Air", false)], "iPhone Air", undefined)).toThrow("several");
});
