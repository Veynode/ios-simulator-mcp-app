import type { Missing } from "../messages";

/** Something that this App needs is not on this computer. An agent reads what to do about it, and the page offers it. */
export class MissingError extends Error {
  readonly missing: Missing;
  constructor(what: string, steps?: string) {
    const ask = steps && `Please set up what the App “iOS simulator” needs. ${what} ${steps}`;
    super(ask ? `${what}\nAsk the person whether they want this, which is written in their words:\n${ask}` : what);
    this.missing = { what, ask };
  }
}

/** The person decides, and does what is theirs alone. */
const CARE =
  "Look first at what is there already and how much room the disk has, tell me what you will install and how large it is, and begin only when I agree. Leave to me what needs my password, my account or my consent to a licence. Do this on the computer that the MCP server of this App runs on. At the end call its tool `simulator` to see that it works. Answer in the language that we speak in this chat.";

const FIRST = "`sudo xcodebuild -runFirstLaunch`";
const IPHONES =
  "If `xcrun simctl list runtimes` then has no iOS: `xcodebuild -downloadPlatform iOS`. If `xcrun simctl list devices available` has no iPhone after that, make one with `xcrun simctl create`.";

/** Xcode is there and has nothing to start. */
export const noSimulator = () => new MissingError("There is no iOS simulator on this Mac yet.", `${IPHONES} ${CARE}`);

/**
 * Why there is no `simctl`, by what the Mac says of it, or undefined if it is something else. `xcode`: where one is,
 * though perhaps not the one that is chosen.
 */
export function whyNoSimctl(said: string, xcode: string | undefined, isMac: boolean): MissingError | undefined {
  if (!isMac) return new MissingError("iOS simulators run on a Mac only, and this computer is none.");
  if (/Xcode.*licen[cs]e/i.test(said))
    return new MissingError(
      "The licence of Xcode has not been accepted on this Mac.",
      `In a terminal: \`sudo xcodebuild -license\`, then ${FIRST}. ${IPHONES} ${CARE}`,
    );
  if (!/^xcrun: error|ENOENT/.test(said)) return undefined;
  if (xcode !== undefined)
    return new MissingError(
      "Xcode is on this Mac, but it is not the one that is chosen for its tools.",
      `In a terminal: \`sudo xcode-select -s "${xcode}/Contents/Developer"\`, then ${FIRST}. ${IPHONES} ${CARE}`,
    );
  return new MissingError(
    "iOS simulators come with Xcode, and it is not on this Mac.",
    `Xcode comes from the App Store (\`open "macappstore://apps.apple.com/app/id497799835"\`), where I press the button. The command line tools alone are not enough. Once it is there: \`sudo xcode-select -s /Applications/Xcode.app/Contents/Developer\`, then ${FIRST}. ${IPHONES} ${CARE}`,
  );
}
