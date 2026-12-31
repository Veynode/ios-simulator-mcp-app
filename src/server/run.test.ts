import { expect, test } from "bun:test";

import { reasonIn, run, SlowError } from "./run";

test("finds what went wrong between simctl's numbers", () => {
  const said = `An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=2):
Simulator device failed to install the application.
Unhandled error domain NSPOSIXErrorDomain, code 2
Underlying error (domain=NSPOSIXErrorDomain, code=2):
\tlstat of /nowhere/No.app failed: No such file or directory
\tUnhandled error domain NSPOSIXErrorDomain, code 2
`;
  expect(reasonIn(said)).toBe(
    "Simulator device failed to install the application. lstat of /nowhere/No.app failed: No such file or directory",
  );
  expect(reasonIn("Invalid device: nope\n")).toBe("Invalid device: nope");
});

test("tells a program that was ended for taking too long from one that failed", async () => {
  await expect(run(["/usr/bin/tail", "-f", "/dev/null"], 50)).rejects.toThrow(SlowError);
  await expect(run(["/usr/bin/false"])).rejects.toThrow("did not work");
});
