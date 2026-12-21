import type { CallEnd } from "../types/call-end.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import { saveSandboxCommits } from "./save-sandbox-commits.ts";

/**
 * What a call came to once drain has checked it. A call that left the story
 * branch out of step (GLOSSARY.md) saves the sandbox's commits since it
 * opened, and its reason goes on to say where they are, or that there were
 * none. Any other end comes back as it was.
 */
export async function endWithCommitsSaved(
  open: OpenSandbox,
  call: string,
  end: CallEnd,
): Promise<CallEnd> {
  if (end.kind !== "out-of-step") return end;
  const saved = await saveSandboxCommits(open, call);
  return { kind: "out-of-step", reason: `${end.reason}. ${saved}` };
}
