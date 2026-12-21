import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";

/**
 * Opens a sandbox (GLOSSARY.md) on a branch, does the work in it, and closes
 * it, also when the work throws. Gives back what the work came to, or why
 * the story needs a human when the sandbox didn't open.
 */
export async function withSandbox<T>(
  agentRunner: AgentRunner,
  opening: { readonly id: string; readonly branch: string },
  work: (sandbox: StorySandbox) => Promise<T>,
): Promise<T | NeedsHuman> {
  const opened = await agentRunner.openSandbox(opening);
  if (opened.kind === "unavailable") {
    return {
      kind: "needs-human",
      reason: `its sandbox didn't open: ${opened.reason}`,
    };
  }
  try {
    return await work(opened.sandbox);
  } finally {
    // Also when a step throws: the error stops the drain.
    await opened.sandbox.close();
  }
}
