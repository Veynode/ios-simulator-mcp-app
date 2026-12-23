import { expect, test } from "bun:test";

import { reasonIn } from "./run";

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
