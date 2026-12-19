import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { Disposition } from "../disposition/disposition.ts";
import type { PolisherResult } from "../polisher-result/polisher-result.ts";
import { afterPolisher } from "./after-polisher.ts";

const FIXED: Disposition = {
  findingId: "security-2",
  outcome: "fixed",
  reason: "The ledger's file is opened once.",
};

const DECLINED: Disposition = {
  findingId: "conventions-1",
  outcome: "declined",
  reason: "Renaming the writer would change a file outside the story.",
};

function returned(
  dispositions: Disposition[],
  commits: number,
): AgentCallOutcome<PolisherResult> {
  return { kind: "returned", result: { dispositions }, commits };
}

test.each<[string, AgentCallOutcome<PolisherResult>]>([
  ["fixed a finding with a commit", returned([FIXED, DECLINED], 1)],
  ["fixed findings with fewer commits", returned([FIXED, FIXED], 1)],
  ["declined every finding with no commit", returned([DECLINED], 0)],
  ["declined every finding, with a commit", returned([DECLINED], 2)],
])("a polisher that %s has polished the story", (_, call) => {
  expect(afterPolisher(call)).toEqual({ kind: "polished" });
});

test.each<[string, AgentCallOutcome<PolisherResult>, string]>([
  [
    "said it fixed a finding, with no commit",
    returned([FIXED, DECLINED], 0),
    "the polisher said it fixed 1 finding, but no commit reached its branch",
  ],
  [
    "said it fixed 2 findings, with no commit",
    returned([FIXED, { ...FIXED, findingId: "security-3" }], 0),
    "the polisher said it fixed 2 findings, but no commit reached its branch",
  ],
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1: Interrupted." },
    "the polisher's agent call failed: claude-code exited with code 1: Interrupted.",
  ],
  [
    "ended early",
    { kind: "ended-early", terminalReason: "max_turns" },
    "the polisher's agent call ended early (max_turns): it reached its maxTurns limit",
  ],
  [
    "ended out of step",
    {
      kind: "out-of-step",
      reason: "the sandbox's branch is gone from the host",
    },
    "the polisher's work isn't all on the host: the sandbox's branch is gone from the host",
  ],
  [
    "has no result after its result retries",
    {
      kind: "no-result",
      problem: { kind: "missing" },
      commits: 1,
      session: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
    },
    "the polisher's reply has no <polisher-result> block",
  ],
  [
    "has a result that misses a finding after its result retries",
    {
      kind: "no-result",
      problem: {
        kind: "fails-schema",
        detail: "✖ no disposition for security-2\n  → at dispositions",
        block: "{}",
      },
      commits: 0,
      session: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
    },
    "the polisher's result doesn't match its schema: ✖ no disposition for security-2\n  → at dispositions",
  ],
])("a polisher that %s needs a human", (_, call, reason) => {
  expect(afterPolisher(call)).toEqual({ kind: "needs-human", reason });
});
