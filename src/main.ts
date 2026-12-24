import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { Engines } from "./server/engines";
import { Screens } from "./server/screens";
import { simulatorServer } from "./server/tools";

/** The page, in the package: see scripts/build.ts. */
declare const PAGE: string | undefined;

const page = async () => (typeof PAGE === "string" ? PAGE : (await import("./page/build")).buildPage());

const engines = new Engines();
const screens = new Screens(engines);
serveStdio(() => simulatorServer(engines, screens, page));

// An error that nobody caught is about one page or one simulator, and does not end all the others.
for (const event of ["uncaughtException", "unhandledRejection"]) process.on(event, (error) => console.error(error));

let ending: Promise<void> | undefined;
const end = () => {
  screens.close();
  void (ending ??= engines.close().then(() => process.exit(0)));
};
// Its client is gone, and it with it.
process.stdin.on("end", end);
process.on("SIGTERM", end);
process.on("SIGINT", end);
