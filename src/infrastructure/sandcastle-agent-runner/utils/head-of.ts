import type { Sandbox } from "@ai-hero/sandcastle";
import { mustExec } from "./must-exec.ts";

/** The commit at `HEAD` in a sandbox that just opened. */
export async function headOf(sandbox: Sandbox): Promise<string> {
  const head = (
    await mustExec(sandbox, "git rev-parse HEAD", "read HEAD")
  ).trim();
  if (!/^[0-9a-f]{40,64}$/u.test(head)) {
    throw new Error(
      `drain read a HEAD that's no commit id in its sandbox: ${head}`,
    );
  }
  return head;
}
