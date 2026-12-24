import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** An App's page is one HTML text: its host lets it load nothing from an address. Only Bun can make it. */
export async function buildPage(): Promise<string> {
  const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));
  const { outputs } = await Bun.build({ entrypoints: [file("main.ts")], target: "browser", minify: true });
  const [html, style, script] = await Promise.all([
    readFile(file("page.html"), "utf8"),
    readFile(file("page.css"), "utf8"),
    outputs[0]!.text(),
  ]);
  // In a script this would end it. It stands in texts only, where a backslash changes nothing.
  const inline = script.replaceAll(/<(?=\/script|!--)/gi, "\\x3c");
  return html.replace("/* style */", () => style).replace("/* script */", () => inline);
}
