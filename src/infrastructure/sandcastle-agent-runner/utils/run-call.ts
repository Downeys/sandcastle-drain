import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AgentProvider } from "@ai-hero/sandcastle";
import type { AgentStep } from "../../../domain/agents/agent-step/agent-step.ts";
import { BRING_BACK_AGENT } from "../constants/bring-back-agent.ts";
import { LEFTOVERS_FILE } from "../constants/leftovers-file.ts";
import { SYNC_ERRORS } from "../constants/sync-errors.ts";
import type { CallEnd } from "../types/call-end.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import type { RanCall } from "../types/ran-call.ts";
import { asAgentCall } from "./as-agent-call.ts";
import { endWithCommitsSaved } from "./end-with-commits-saved.ts";
import { isTagged } from "./is-tagged.ts";
import { mustExec } from "./must-exec.ts";
import { oneLine } from "./one-line.ts";
import { runAgent } from "./run-agent.ts";
import { syncFailure } from "./sync-failure.ts";
import { treeCheck } from "./tree-check.ts";
import { withCleanTree } from "./with-clean-tree.ts";

/**
 * Prints the patch that drain's clean-tree wrapper saved in the sandbox, in
 * base64, and removes it. Providers decode a command's output as UTF-8, and
 * base64 keeps a patch's bytes exact. Plain `base64`, since macOS's has no
 * `-w`, and Node skips the line breaks.
 */
const COLLECT_LEFTOVERS = `drain_patch="$(git rev-parse --absolute-git-dir)/${LEFTOVERS_FILE}" || exit 1
if [ -f "$drain_patch" ]; then base64 < "$drain_patch" && rm -f "$drain_patch"; fi`;

/**
 * Runs one agent call in the story's sandbox, and checks that the story
 * branch on the host then holds what the sandbox holds (ADR 0003). It times
 * the call by the runner's clock, which it reads right before and right
 * after the call, and gives back what the call's stream showed.
 *
 * A call that sandcastle says failed hit the subscription limit when its
 * agent's turn ended with Claude Code's `rate_limit` error. A call ended
 * early when its `result` event's `terminal_reason` says so, whether
 * sandcastle says it failed or not (ADR 0004). An exit 1 after `completed`,
 * a call with no `result` event and a call that went silent stay failed.
 *
 * 1. The call's stream goes in the story run's logs as its transcript,
 *    `<n>-<step>.transcript.jsonl`, and what the agent left uncommitted as
 *    `<n>-<step>.uncommitted.patch`.
 * 2. sandcastle also brings a failed call's commits back, but says nothing
 *    when that fails, and brings nothing back after a call goes silent. So
 *    after a call that fails, ends early or hits the limit, a run that does
 *    nothing brings back the rest. A limit hit's commits are those sandcastle
 *    brought back with its error, and those that run brought.
 * 3. The tree of the story branch on the host must match the tree at `HEAD`
 *    in the sandbox. sandcastle's sync can fail without an error.
 * 4. If the host is out of step, the sandbox's commits since it opened go in
 *    the logs as `<n>-<step>.sandbox-commits.patch`, and the reason names
 *    that file. Out of step wins over the call's own outcome.
 */
export async function runCall(
  open: OpenSandbox,
  {
    agent,
    prompt,
    step,
  }: {
    readonly agent: AgentProvider;
    readonly prompt: string;
    readonly step: AgentStep;
  },
): Promise<RanCall> {
  open.runs += 1;
  const call = `${open.runs}-${step}`;
  return runAgent(open, {
    call,
    agent,
    wrap: (watched) => asAgentCall(withCleanTree(watched)),
    prompt,
    name: step,
    after: (end) => afterCall(open, call, end),
  });
}

/**
 * Steps 1 to 4 of `runCall`, after the call itself: saves what it left
 * uncommitted, brings back a failed call's commits, and checks the host is
 * in step. It gives back what the call came to, and the name of the patch of
 * what the call left uncommitted, if it left anything. The bring-back run's
 * patch isn't the call's.
 */
async function afterCall(
  open: OpenSandbox,
  call: string,
  end: CallEnd,
): Promise<{ readonly end: CallEnd; readonly leftovers?: string }> {
  let outcome = end;
  // Right away, before a later run can overwrite the patch.
  const leftovers = await collectLeftovers(open, `${call}.uncommitted.patch`);
  const left = leftovers === undefined ? {} : { leftovers };
  if (
    outcome.kind === "failed" ||
    outcome.kind === "ended-early" ||
    outcome.kind === "rate-limited"
  ) {
    const brought = await bringBack(open);
    // Files changed after the failed call's own clean-up, such as by a
    // process it left running, are saved apart.
    await collectLeftovers(open, `${call}.bring-back.uncommitted.patch`);
    if (brought.kind === "failed") {
      outcome = { kind: "out-of-step", reason: brought.reason };
    } else if (outcome.kind === "rate-limited") {
      outcome = { ...outcome, commits: outcome.commits + brought.commits };
    }
  }
  if (outcome.kind !== "out-of-step") {
    const difference = await treeCheck(open);
    if (difference !== undefined) {
      outcome = { kind: "out-of-step", reason: difference };
    }
  }
  return { end: await endWithCommitsSaved(open, call, outcome), ...left };
}

/**
 * Brings back what's left of a failed call's commits with a run that does
 * nothing, and returns how many it brought, or why the host is out of step
 * if that run fails.
 */
async function bringBack(
  open: OpenSandbox,
): Promise<
  | { readonly kind: "brought"; readonly commits: number }
  | { readonly kind: "failed"; readonly reason: string }
> {
  try {
    const run = await open.sandbox.run({
      agent: withCleanTree(BRING_BACK_AGENT),
      prompt: "",
      name: "bring-back",
      maxIterations: 1,
    });
    return { kind: "brought", commits: run.commits.length };
  } catch (error) {
    if (isTagged(error, SYNC_ERRORS)) {
      return { kind: "failed", reason: syncFailure(error) };
    }
    // Its clean-up failed, so sandcastle didn't sync.
    if (isTagged(error, ["AgentError"])) {
      return {
        kind: "failed",
        reason: `the run that brings commits back failed: ${oneLine(error.message)}`,
      };
    }
    throw error;
  }
}

/**
 * Moves the patch that drain's clean-tree wrapper saved in the sandbox to
 * this file in the story run's logs, if the agent left anything uncommitted,
 * and gives back the file's name then. Throws if the sandbox can't hand it
 * over.
 */
async function collectLeftovers(
  open: OpenSandbox,
  file: string,
): Promise<string | undefined> {
  const patch = Buffer.from(
    await mustExec(
      open.sandbox,
      COLLECT_LEFTOVERS,
      "collect what an agent left uncommitted",
    ),
    "base64",
  );
  if (patch.length === 0) return undefined;
  await mkdir(open.logs, { recursive: true });
  await writeFile(path.join(open.logs, file), patch);
  return file;
}
