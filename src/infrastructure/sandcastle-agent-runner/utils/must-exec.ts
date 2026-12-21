import type { Sandbox } from "@ai-hero/sandcastle";
import { oneLine } from "./one-line.ts";

/**
 * A sandbox command's output. Throws if the command fails, since the sandbox
 * is then broken.
 */
export async function mustExec(
  sandbox: Sandbox,
  command: string,
  purpose: string,
): Promise<string> {
  const { stdout, stderr, exitCode } = await sandbox.exec(command);
  if (exitCode !== 0) {
    throw new Error(
      `drain couldn't ${purpose} in its sandbox: ${oneLine(stderr)}`,
    );
  }
  return stdout;
}
