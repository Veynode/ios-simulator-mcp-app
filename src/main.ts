import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { setTimeout as sleep } from "node:timers/promises";

import { Engines } from "./server/engines";
import { Screens } from "./server/screens";
import { simulatorServer } from "./server/tools";

/** The page, in the package: see scripts/build.ts. */
declare const PAGE: string | undefined;

const page = async () => (typeof PAGE === "string" ? PAGE : (await import("./page/build")).buildPage());

/** A message that is larger ends the connection, and a drawing on the screen of an iPad has some megabytes. */
const LARGEST = 32 * 1024 * 1024;
/** So long a recording has to be saved in. Its client waits little longer before it kills this. */
const SAVE_MS = 2500;

const engines = new Engines();
const screens = new Screens(engines);
serveStdio(() => simulatorServer(engines, screens, page), {
  transport: new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: LARGEST }),
});

// An error that nobody caught is about one page or one simulator, and does not end all the others.
for (const event of ["uncaughtException", "unhandledRejection"]) process.on(event, (error) => console.error(error));

let ending: Promise<void> | undefined;
const end = () => {
  ending ??= Promise.race([screens.close(), sleep(SAVE_MS)])
    .then(() => engines.close())
    .finally(() => process.exit(0));
};
// Its client is gone, and it with it.
process.stdin.on("end", end);
process.on("SIGTERM", end);
process.on("SIGINT", end);
