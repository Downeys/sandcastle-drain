import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { TriagedFindings } from "../triage/types/triaged-findings.ts";
import { afterReviewRound } from "./after-review-round.ts";

/** A defect the security lens found, which triage routes to the polisher. */
const DEFECT: Finding = {
  id: "security-1",
  lens: "security",
  category: "defect",
  summary: "The ledger's file is opened for every line.",
  file: "src/ledger.ts",
  lines: "12",
  evidence: { source: "code", quote: "appendFileSync(file, line)" },
  suggestedFix: "Open it once.",
};

/** A performance finding of the conventions lens, which triage defers. */
const SLOW: Finding = {
  ...DEFECT,
  id: "conventions-1",
  lens: "conventions",
  category: "performance",
};

const NOTHING_ROUTED: TriagedFindings = {
  polisher: [],
  deferred: [],
  dropped: [],
};

test("a round whose lenses all returned, and that routes nothing to the polisher, ends the review", () => {
  expect(
    afterReviewRound({
      lenses: [returned("conventions", [SLOW]), returned("security", [])],
      triage: { polisher: [], deferred: [SLOW], dropped: [] },
      reopened: [],
    }),
  ).toEqual({ kind: "reviewed" });
});

test("a round that routes findings to the polisher has them polished", () => {
  expect(
    afterReviewRound({
      lenses: [returned("conventions", [SLOW]), returned("security", [DEFECT])],
      triage: { polisher: [DEFECT], deferred: [SLOW], dropped: [] },
      reopened: [],
    }),
  ).toEqual({ kind: "polish", findings: [DEFECT] });
});

test("a round whose only findings for the polisher are reopened ones has them polished", () => {
  expect(
    afterReviewRound({
      lenses: [returned("conventions", [SLOW]), returned("security", [])],
      triage: { polisher: [], deferred: [SLOW], dropped: [] },
      reopened: [DEFECT],
    }),
  ).toEqual({ kind: "polish", findings: [DEFECT] });
});

test("a round has its reopened findings polished after the ones triage routed", () => {
  const routed = { ...DEFECT, id: "security-3" };

  expect(
    afterReviewRound({
      lenses: [returned("conventions", []), returned("security", [routed])],
      triage: { polisher: [routed], deferred: [], dropped: [] },
      reopened: [DEFECT],
    }),
  ).toEqual({ kind: "polish", findings: [routed, DEFECT] });
});

test.each<[string, AgentCallOutcome<LensResult>, string]>([
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1: Interrupted." },
    "the security lens's agent call failed: claude-code exited with code 1: Interrupted.",
  ],
  [
    "ended early",
    { kind: "ended-early", terminalReason: "max_turns" },
    "the security lens's agent call ended early (max_turns): it reached its maxTurns limit",
  ],
  [
    "ended out of step",
    { kind: "out-of-step", reason: "its run brought 1 commit to the story" },
    "the security lens left its branch out of step: its run brought 1 commit to the story",
  ],
  [
    "has no result after its result retries",
    {
      kind: "no-result",
      problem: { kind: "missing" },
      commits: 0,
      session: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
    },
    "the security lens's reply has no <lens-result> block",
  ],
  [
    "has an invalid result after its result retries",
    {
      kind: "no-result",
      problem: {
        kind: "fails-schema",
        detail: "✖ Invalid input → at findings[0].category",
        block: "{}",
      },
      commits: 0,
      session: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
    },
    "the security lens's result doesn't match its schema: ✖ Invalid input → at findings[0].category",
  ],
])(
  "a round with a lens whose agent call %s needs a human, even with findings for the polisher",
  (_, call, reason) => {
    expect(
      afterReviewRound({
        lenses: [returned("conventions", [DEFECT]), { lens: "security", call }],
        triage: { polisher: [DEFECT], deferred: [], dropped: [] },
        reopened: [],
      }),
    ).toEqual({ kind: "needs-human", reason });
  },
);

test("names every lens with a problem, in the config's order", () => {
  expect(
    afterReviewRound({
      lenses: [
        {
          lens: "completeness",
          call: { kind: "failed", reason: "claude-code exited with code 1" },
        },
        returned("conventions", []),
        {
          lens: "ui-ux",
          call: { kind: "ended-early", terminalReason: "budget_exhausted" },
        },
      ],
      triage: NOTHING_ROUTED,
      reopened: [],
    }),
  ).toEqual({
    kind: "needs-human",
    reason:
      "the completeness lens's agent call failed: claude-code exited with code 1; " +
      "the ui-ux lens's agent call ended early (budget_exhausted): it reached its maxBudgetUsd limit",
  });
});

/** A lens's agent call that returned these findings. */
function returned(
  lens: Lens,
  findings: readonly Finding[],
): { readonly lens: Lens; readonly call: AgentCallOutcome<LensResult> } {
  return {
    lens,
    call: { kind: "returned", result: { findings, previous: [] }, commits: 0 },
  };
}
