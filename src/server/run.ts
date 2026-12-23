const TIMEOUT_MS = 20_000;

/** What is worth reading of what a program said when it failed: `simctl` puts the numbers of its errors around it. */
export const reasonIn = (wrong: string): string =>
  wrong
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^Unhandled error|\(domain=\S+, code=-?\d+\):$/.test(line))
    .slice(0, 3)
    .join(" ");

/** Runs a program of the Mac or of Xcode, with fixed arguments and never through a shell. */
export async function run(command: string[], timeout = TIMEOUT_MS, input?: string): Promise<string> {
  const stdin = input === undefined ? "ignore" : new Blob([input]);
  // Without this, `simctl pbcopy` takes a text for something else than UTF-8.
  const env = { ...process.env, LC_ALL: "en_US.UTF-8" };
  const child = Bun.spawn(command, { env, stdin, stdout: "pipe", stderr: "pipe", timeout });
  const [said, wrong, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(reasonIn(wrong) || `${command.slice(0, 3).join(" ")} did not work`);
  return said;
}
