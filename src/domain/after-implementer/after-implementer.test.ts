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
