import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../implementer-result/implementer-result.ts";
import { afterImplementer } from "./after-implementer.ts";

test("a story whose implementer is done with a commit is drained, with its summary and subject", () => {
  const call = returned(
    {
      ...done,
      summary: "Each agent call appends a line to the ledger.",
      subject: "feat(ledger): record every agent call",
    },
    1,
  );

  expect(afterImplementer(call)).toEqual({
    kind: "drained",
    summary: "Each agent call appends a line to the ledger.",
    subject: "feat(ledger): record every agent call",
  });
});

test("a drained story has no subject when its implementer proposes none", () => {
  expect(afterImplementer(returned(done, 3))).toEqual({
    kind: "drained",
    summary: "Recorded every agent call.",
  });
});

test("a story whose implementer is done with a commit is drained, even with a criterion it says isn't met", () => {
  const call = returned(
    {
      ...done,
      criteria: [
        { criterion: "It records.", met: true, evidence: "ledger.test.ts" },
        { criterion: "It sums up.", met: false, evidence: "Not started." },
      ],
    },
    2,
  );

  expect(afterImplementer(call).kind).toBe("drained");
});

test("a story whose implementer is done without a commit needs a human", () => {
  expect(afterImplementer(returned(done, 0))).toEqual({
    kind: "needs-human",
    reason:
      "the implementer said it was done, but no commit reached its story branch",
  });
});

test("a story whose implementer asks a question needs a human, who gets the question", () => {
  const call = returned(
    {
      ...done,
      outcome: {
        kind: "needs-human",
        question: "Which currency should totals use?",
      },
    },
    1,
  );

  expect(afterImplementer(call)).toEqual({
    kind: "needs-human",
    reason: "the implementer asks: Which currency should totals use?",
  });
});

test("a story whose implementer proposes a split needs a human, who gets the stories it suggests", () => {
  const call = returned(
    {
      ...done,
      outcome: {
        kind: "split-proposed",
        stories: [
          { title: "Record agent calls", acceptanceCriteria: ["It records."] },
          { title: "Record check runs", acceptanceCriteria: ["It records."] },
        ],
      },
    },
    0,
  );

  expect(afterImplementer(call)).toEqual({
    kind: "needs-human",
    reason:
      "the implementer proposes splitting it into 2 stories (Record agent calls; Record check runs), which drain doesn't create",
  });
});

test("a story whose implementer's agent call failed needs a human, who gets the reason", () => {
  const call: AgentCallOutcome<ImplementerResult> = {
    kind: "failed",
    reason: "claude-code exited with code 1: Overloaded",
  };

  expect(afterImplementer(call)).toEqual({
    kind: "needs-human",
    reason:
      "the implementer's agent call failed: claude-code exited with code 1: Overloaded",
  });
});

test.each<[string, string, string | undefined, string]>([
  [
    "at its turn limit",
    "max_turns",
    undefined,
    "the implementer's agent call ended early (max_turns): it reached its maxTurns limit",
  ],
  [
    "at its budget",
    "budget_exhausted",
    undefined,
    "the implementer's agent call ended early (budget_exhausted): it reached its maxBudgetUsd limit",
  ],
  [
    "as its context refilled right after each compaction",
    "rapid_refill_breaker",
    "Autocompact is thrashing: the context refilled to the limit within 3 turns of the previous compact, 3 times in a row.",
    "the implementer's agent call ended early (rapid_refill_breaker): its context refilled right after each compaction, so its compactAt may be too small for its tool output",
  ],
  [
    "for a reason drain doesn't know, with a detail",
    "prompt_too_long",
    "Prompt is too long",
    "the implementer's agent call ended early (prompt_too_long): Prompt is too long",
  ],
  [
    "for a reason drain doesn't know, without one",
    "prompt_too_long",
    undefined,
    "the implementer's agent call ended early (prompt_too_long)",
  ],
])(
  "a story whose implementer's agent call ended early, %s, needs a human, who learns why",
  (_, terminalReason, detail, reason) => {
    const call: AgentCallOutcome<ImplementerResult> = {
      kind: "ended-early",
      terminalReason,
      ...(detail === undefined ? {} : { detail }),
    };

    expect(afterImplementer(call)).toEqual({ kind: "needs-human", reason });
  },
);

test("a story whose sandbox ended out of step with the host needs a human, who gets the reason", () => {
  const call: AgentCallOutcome<ImplementerResult> = {
    kind: "out-of-step",
    reason:
      "the sandbox's branch has tree 3f2a1c9 on the host and 8b7e6d5 in the sandbox. The sandbox's commits since it opened are in .sandcastle-drain/runs/2026-12-14T103205Z/ledger/1-implementer.sandbox-commits.patch",
  };

  expect(afterImplementer(call)).toEqual({
    kind: "needs-human",
    reason:
      "the implementer's work isn't all on the host: the sandbox's branch has tree 3f2a1c9 on the host and 8b7e6d5 in the sandbox. The sandbox's commits since it opened are in .sandcastle-drain/runs/2026-12-14T103205Z/ledger/1-implementer.sandbox-commits.patch",
  });
});

test.each<[string, ResultProblem, string]>([
  [
    "no result",
    { kind: "missing" },
    "the implementer's reply has no <implementer-result> block",
  ],
  [
    "a result that isn't JSON",
    {
      kind: "invalid-json",
      detail: "Unexpected token 'd'",
      block: "done",
    },
    "the implementer's result isn't valid JSON: Unexpected token 'd'",
  ],
  [
    "a result that doesn't match its schema",
    {
      kind: "fails-schema",
      detail: "✖ Invalid input → at summary",
      block: '{"outcome": "done", "criteria": []}',
    },
    "the implementer's result doesn't match its schema: ✖ Invalid input → at summary",
  ],
])(
  "a story whose implementer gives %s needs a human, who gets the problem",
  (_, problem, reason) => {
    const call: AgentCallOutcome<ImplementerResult> = {
      kind: "no-result",
      problem,
      commits: 1,
      session: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
    };

    expect(afterImplementer(call)).toEqual({ kind: "needs-human", reason });
  },
);

const done: ImplementerResult = {
  outcome: { kind: "done" },
  criteria: [
    { criterion: "It records.", met: true, evidence: "ledger.test.ts" },
  ],
  summary: "Recorded every agent call.",
};

function returned(
  result: ImplementerResult,
  commits: number,
): AgentCallOutcome<ImplementerResult> {
  return { kind: "returned", result, commits };
}
