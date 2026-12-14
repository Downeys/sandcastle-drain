import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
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
