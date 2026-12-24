// Installs what `npm pack` made in an empty folder, as a person gets it, and asks it for its tools and its page.
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { bin, name, version } from "../package.json";

const folder = await mkdtemp(join(tmpdir(), "try-"));
const client = new Client({ name: "try", version });
try {
  await $`npm install --prefix ${folder} --no-audit --no-fund ${resolve(process.argv[2]!)}`.quiet();
  const program = join(folder, "node_modules", name, bin);
  await client.connect(new StdioClientTransport({ command: "node", args: [program], stderr: "inherit" }));
  if (client.getServerVersion()?.version !== version) throw new Error("It is another version");
  const { tools } = await client.listTools();
  const { contents } = await client.readResource({ uri: "ui://ios-simulator/page" });
  const [page] = contents;
  if (!page || !("text" in page) || !page.text.includes("</script>")) throw new Error("It has no page");
  console.log(`${name} ${version}: ${tools.map((tool) => tool.name).join(", ")}`);
} finally {
  await client.close();
  await rm(folder, { recursive: true, force: true });
}
