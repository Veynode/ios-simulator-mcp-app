import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { fileURLToPath } from "node:url";

import { Engines } from "./server/engines";
import { Screens } from "./server/screens";
import { simulatorServer } from "./server/tools";

/** An App's page is one HTML text: its host lets it load nothing from an address. */
async function page(): Promise<string> {
  const file = (name: string) => fileURLToPath(new URL(`page/${name}`, import.meta.url));
  const { outputs } = await Bun.build({ entrypoints: [file("main.ts")], target: "browser", minify: true });
  const [html, style, script] = await Promise.all([
    Bun.file(file("page.html")).text(),
    Bun.file(file("page.css")).text(),
    outputs[0]!.text(),
  ]);
  // In a script this would end it. It stands in texts only, where a backslash changes nothing.
  const inline = script.replaceAll(/<(?=\/script|!--)/gi, "\\x3c");
  return html.replace("/* style */", () => style).replace("/* script */", () => inline);
}

const engines = new Engines();
const screens = new Screens(engines);
serveStdio(() => simulatorServer(engines, screens, page));

let ending: Promise<void> | undefined;
const end = () => {
  screens.close();
  void (ending ??= engines.close().then(() => process.exit(0)));
};
// Its client is gone, and it with it.
process.stdin.on("end", end);
process.on("SIGTERM", end);
process.on("SIGINT", end);
