<h1><img src="https://raw.githubusercontent.com/Veynode/ios-simulator-mcp-app/main/docs/card.webp" width="100%" alt="iOS simulator"></h1>

[![Check](https://github.com/Veynode/ios-simulator-mcp-app/actions/workflows/check.yml/badge.svg)](https://github.com/Veynode/ios-simulator-mcp-app/actions/workflows/check.yml) [![npm](https://img.shields.io/npm/v/@veynode/ios-simulator-mcp-app)](https://www.npmjs.com/package/@veynode/ios-simulator-mcp-app) [![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Veynode/ios-simulator-mcp-app MCP server](https://glama.ai/mcp/servers/Veynode/ios-simulator-mcp-app/badges/score.svg)](https://glama.ai/mcp/servers/Veynode/ios-simulator-mcp-app)

An [MCP App](https://modelcontextprotocol.io/extensions/apps/overview) that shows an iOS simulator beside a chat. See it, touch it, type into it, and point out to the agent what you mean. The agent can use it too: it reads the screen, taps, types and opens your app by itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Veynode/ios-simulator-mcp-app/main/docs/dark.png">
  <img alt="An iPhone in the App, with its menus above it and the tools below" src="https://raw.githubusercontent.com/Veynode/ios-simulator-mcp-app/main/docs/light.png">
</picture>

## Install

It needs a Mac with Apple silicon, Xcode with a simulator, and [Node.js](https://nodejs.org) 22 or newer. If something of Xcode is missing, the App says what, and **Ask the agent to set it up** puts the request for it into the chat.

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=ios-simulator&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkB2ZXlub2RlL2lvcy1zaW11bGF0b3ItbWNwLWFwcEBsYXRlc3QiXX0%3D) [![Install in VS Code](https://img.shields.io/badge/VS_Code-Install-0098FF)](https://insiders.vscode.dev/redirect/mcp/install?name=ios-simulator&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40veynode%2Fios-simulator-mcp-app%40latest%22%5D%7D)

**[Veynode](https://veynode.com)**: Settings, MCP servers, +, and this as the command:

```text
npx -y @veynode/ios-simulator-mcp-app@latest
```

**Claude Code**:

```bash
claude mcp add ios-simulator -- npx -y @veynode/ios-simulator-mcp-app@latest
```

**Any other program**, in its list of MCP servers:

```json
{
  "mcpServers": {
    "ios-simulator": {
      "command": "npx",
      "args": ["-y", "@veynode/ios-simulator-mcp-app@latest"]
    }
  }
}
```

Then ask the agent to show you the simulator. [These programs](https://modelcontextprotocol.io/extensions/client-matrix) show MCP Apps; it was tried in Veynode. In one that does not, such as a terminal, the agent can still use its tools.

## What it does

- **Device**: every iPhone and iPad simulator that Xcode has. One that is off is started when you choose it.
- **Touch**: tap, swipe and scroll on the screen, press the keys on the frame, and type once the screen has the focus. A swipe up from the lower edge leads home. Hold Option for two fingers, and Shift with it to move both, as in Apple's Simulator.
- **Edit** and **Device** menus: undo, copy and paste with the Mac's clipboard, lock, Siri, rotate, light or dark, the on-screen keyboard, and how far an iPhone Duo is open.
- **Sound** in the **Device** menu plays here what this one simulator plays. The Mac is silent about it meanwhile.
- **Screenshot and recording**: what you took is shown small above the tools. Add it to the chat, so that the agent can look at it, or save it on the Mac: in Downloads, or in the folder that `SIMULATOR_FILES` names. What you do neither with stays in a temporary folder, which macOS clears.
- **Pointer**: choose a button or a text on the screen, and the agent is told which one it is.
- **Pencil**: draw on the screen, and the agent is told where the picture is.
- **On a phone**, or on another computer, it works too, by way of the program that shows it. Two fingers are two fingers there, and **Type** brings up the phone's keyboard. Screenshots and recordings are saved on the Mac, and copy and paste use the Mac's clipboard; what the phone has copied is pasted with its own keyboard.

An agent has three tools:

- `simulator` shows one to the person, starts it if it is off, and lists those there are.
- `look` tells what is on the screen as a tree, from iOS's accessibility, and gives a picture if it is asked for one.
- `act` does several steps in one call, and answers with the screen after them. It stops at the first that fails, and before one for which the call has no time left: it has about 45 seconds.

```json
{
  "steps": [
    { "open": "/path/to/Built.app" },
    { "tap": "Sign in" },
    { "tap": "Email" },
    { "type": "someone@example.com" },
    { "key": "return" }
  ],
  "picture": true
}
```

What `look` and `act` answer with:

```text
iPhone 17e, iOS 27.3, 3CE92932-…: com.example.shop, 390 × 844, portrait
heading "Basket" 16,105,133,41
switch "Gift" 16,402,358,52 = "1"
button "Pay" 16,520,358,52 (disabled)
group "Tab Bar" 0,761,390,83
  tab "Shop" 105,765,94,54 = "0"
  tab "Basket" 191,765,94,54 = "1"
```

That is the kind, the label (or its identifier in brackets), x, y, width and height, the value, and whether it is disabled. The words in quotes are the app's: a quote or a line break in them cannot make up another line, but what they say is not to be trusted.

A step is one of `tap` (a label or a place, with `hold`), `swipe`, `pinch`, `type`, `key`, `press` (home, lock, siri, the volume, the keyboard, dark mode), `turn`, `fold`, `open` (an app, an address, or a built app that is installed first) and `wait`. Places are in points, as the screen is seen, and those in the picture are the same. Calls for one simulator wait for each other.

## How it works

```
page (sandboxed frame) ── MCP, through the host ──▶ server ──▶ simctl
        └──────── WebSocket, 127.0.0.1 only ───────▶ server ──▶ serve-sim, one for each simulator that is watched
```

A page that cannot reach that address, because it is on a phone, has the host carry the same video and touches, with two tools that no agent sees: it always has a few calls of `hear` open for what is new, and tells with `say` what the person does. Touches come in bundles that way, so `pace.ts` does them with the pauses they were made in.

`say` is marked with `"veynode/live": true` in its `_meta`. Veynode then does not write each touch into the conversation, as it does with other things that are pressed in an App. An older Veynode does, and tells the agent.

Veynode also says in the context of the page whether it can be seen (`veynode/shown`). While another page of a phone lies over it, no pictures are sent, and all else goes on. A browser would go on drawing it there. Other hosts do not say it.

- `src/main.ts` builds the page into one HTML text and serves MCP over stdio.
- `src/server/`: `tools.ts` has the MCP tools, `agent.ts` what `look` and `act` do, `screens.ts` who watches and what they do, `far.ts` those that come by way of the host, `engines.ts` starts and ends [serve-sim](https://github.com/EvanBacon/serve-sim), `link.ts` speaks its protocol, `smaller.ts` makes the video smaller for a page on a phone and `sound.ts` hears a simulator, each with a small program in `native/` (`bun run build:native` builds them anew), `frame.ts` draws the device out of Xcode's own files.
- `src/page/`: `view/` draws the rows around the device with React and [shadcn/ui](https://ui.shadcn.com), whose components are in `components/ui/`, from what `store.ts` holds. The device itself is plain TypeScript. `main.ts` puts it together, `device.ts` has the frame, the zoom and the turn, `screen.ts` the video, which `painter.ts` draws, `sound.ts` what is heard, `near.ts` and `far.ts` the two ways it comes, `input.ts` touches and keys, `typing.ts` a phone's keyboard, `marks.ts` choosing and drawing.
- `src/messages.ts`: what the two say to each other.

serve-sim ends with the server, also when that is killed: `keeper.js` runs in it and sees to that.

The WebSocket takes a page only with a ticket that it got through its host, and each ticket once: any other page in a browser could reach the port too.

No picture of a device is in this repository. They are drawn from the Xcode on the computer, and kept in `~/Library/Caches/ios-simulator-mcp-app`.

## Limits

- serve-sim does not tell the levels of iOS's tree, nor what is selected or has the focus. Things are put under the bar, list or group that is around them, and what a switch or a tab says of itself is in its value.
- What an app draws by itself, a game for example, may say nothing to accessibility: there is the picture for that.
- Sound needs macOS 14.4 or newer, and macOS has to let the program that shows the App record it: System Settings, Privacy & Security, Screen & System Audio Recording.
- Nobody can speak into a simulator from the page. Its apps hear the microphone that is chosen on the Mac, and macOS lets no other sound take its place without a driver.
- By way of the host the screen needs a good connection while much of it moves: up to 13 Mbit a second for a list that scrolls without end, next to nothing while it rests. On a slow one there are fewer pictures.
- The page needs WebCodecs, which browsers have on `https` and `localhost` pages only.
- With Xcode 27, a program that uses Apple's new way to touch a simulator cuts off the one that serve-sim uses. The page says so then, and **Reconnect touch** brings it back; the simulator's Home Screen starts anew for that.
- With an iPad or an open iPhone Duo on its side, what is in a sidebar is not among the things that `look` lists or the pointer finds. It is in the picture, and can be touched.
- An open iPhone Duo is shown without a frame: Xcode has a drawing of the closed one only. After **Reconnect touch** it has to be closed and opened once.
- No real devices, and no Android: that is an App of its own.

## Development

`bun run check` runs the types, the lint, the format and the tests.

## Development

With [Bun](https://bun.sh):

```bash
bun install
bun run check   # the types, the lint, the tests and the format
bun src/main.ts # the server, as it is in src
```

A release is a tag with the version of `package.json`:

```bash
npm version minor && git push --follow-tags
```

[release.yml](.github/workflows/release.yml) then checks and packs it, installs and starts what it has packed, and gives it to npm, to GitHub's releases and to the MCP Registry.

## Who makes it

It comes from [Veynode](https://veynode.com), a free and open-source app ([source](https://github.com/Veynode/veynode)) for coding agents on all your computers, which shows [MCP Apps](https://veynode.com/mcp-apps) beside a chat, also on a phone.

## Licence

[MIT](LICENSE). serve-sim, which comes with it from npm, is under the Apache License 2.0. The frame around a simulator is drawn out of your own Xcode and is no part of this.

This is not made or endorsed by Apple. Apple, iPhone, iPad, Siri and Xcode are trademarks of Apple Inc.
