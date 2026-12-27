import tailwind from "bun-plugin-tailwind";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const file = (name: string) => fileURLToPath(new URL(name, import.meta.url));

/** An App's page is one HTML text: its host lets it load nothing from an address. Only Bun can make it. */
export async function buildPage(): Promise<string> {
  return (await makePage()).html;
}

/** `inputs`: the files that went into it. */
export async function makePage(): Promise<{ html: string; inputs: string[] }> {
  const { outputs, metafile } = await Bun.build({
    entrypoints: [file("main.ts"), file("page.css")],
    target: "browser",
    minify: true,
    metafile: true,
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [tailwind],
  });
  const textOf = (ending: string) => outputs.find(({ path }) => path.endsWith(ending))!.text();
  const [html, style, script] = await Promise.all([readFile(file("page.html"), "utf8"), textOf(".css"), textOf(".js")]);
  // One letter beyond ASCII would make the whole of it take twice the memory.
  const code = inAscii(script);
  // Not each host packs what it sends, and a phone would load more than twice as much.
  const packed = deflateSync(style + code, { level: 9 }).toString("base64");
  return {
    html: html.replace("/* packed */", () => packed).replace("/* style */", String(style.length)),
    inputs: Object.keys(metafile!.inputs),
  };
}

/** The same program with other letters. They stand in texts and patterns only, where this means the same. */
export function inAscii(script: string): string {
  if (/String\.raw`[^`]*[\u0080-\uffff]/.test(script)) throw new Error("Here a letter would not stay the same");
  return script.replaceAll(/[\u0080-\uffff]/g, (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
