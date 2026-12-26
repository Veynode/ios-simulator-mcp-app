import { expect, test } from "bun:test";

import { whyNoSimctl } from "./missing";

const NONE = 'xcrun: error: unable to find utility "simctl", not a developer tool or in PATH';

test("tells an Xcode that is not there from one that is not chosen", () => {
  expect(whyNoSimctl(NONE, undefined, true)?.missing.ask).toContain("App Store");
  const other = whyNoSimctl(NONE, "/Applications/Xcode-beta.app", true)?.missing.ask;
  expect(other).toContain('xcode-select -s "/Applications/Xcode-beta.app/Contents/Developer"');
  expect(other).not.toContain("App Store");
});

test("knows a licence that was not accepted, and leaves other errors alone", () => {
  const said = "You have not agreed to the Xcode license agreements. Please run 'sudo xcodebuild -license'";
  expect(whyNoSimctl(said, "/Applications/Xcode.app", true)?.missing.what).toContain("licence");
  expect(whyNoSimctl("Invalid device: 1", "/Applications/Xcode.app", true)).toBeUndefined();
});

test("offers nothing to install where no simulator can run", () => {
  expect(whyNoSimctl("spawn /usr/bin/xcrun ENOENT", undefined, false)?.missing.ask).toBeUndefined();
});
