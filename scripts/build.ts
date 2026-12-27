// Makes what the package holds: one program for Node, with the page in it, and the licences of what went into both.
import { cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { inAscii, makePage } from "../src/page/build";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");
/** They go into the page as styles and as sources that were copied, which no list of files tells. */
const OF_STYLE = ["tailwindcss", "tw-animate-css", "shadcn"].map((name) => `node_modules/${name}/`);

await rm(DIST, { recursive: true, force: true });
const { html, inputs: ofPage } = await makePage();
const built = await Bun.build({
  entrypoints: [join(ROOT, "src/main.ts")],
  outdir: join(DIST, "server"),
  target: "node",
  external: ["serve-sim"],
  minify: true,
  metafile: true,
  banner: "#!/usr/bin/env node",
  define: { PAGE: JSON.stringify(html) },
});
await cp(join(ROOT, "src/server/keeper.js"), join(DIST, "server/keeper.js"));

const program = join(DIST, "server/main.js");
await writeFile(program, inAscii(await readFile(program, "utf8")));

const inputs = [...Object.keys(built.metafile!.inputs), ...ofPage, ...OF_STYLE];
const packages = new Set(inputs.flatMap((path) => /node_modules\/((?:@[^/]+\/)?[^/]+)\/[^]*$/.exec(path)?.[1] ?? []));
const notices = [...packages].toSorted().map(async (name) => {
  const folder = join(ROOT, "node_modules", name);
  const file = (await readdir(folder)).find((one) => /^licen[cs]e/i.test(one));
  if (!file) throw new Error(`${name} has no licence`);
  return `${name}\n\n${(await readFile(join(folder, file), "utf8")).trim()}\n`;
});
await writeFile(join(DIST, "LICENSES.txt"), (await Promise.all(notices)).join(`\n${"-".repeat(80)}\n\n`));
