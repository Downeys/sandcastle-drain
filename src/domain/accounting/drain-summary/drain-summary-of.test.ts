import { expect, test } from "vitest";
import type { Category } from "../../review/category/category.ts";
import type { SkipReason } from "../../drains/drain-event/types/skip-reason.ts";
import type { StepTotals } from "./types/step-totals.ts";
import type { SummarizedStory } from "./types/summarized-story.ts";
import type { Totals } from "./types/totals.ts";
import type { Finding } from "../../review/finding/finding.ts";
import type { LedgerLine } from "../ledger-line/ledger-line.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { AgentCallOutcome } from "../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { CompletedStep } from "../../drains/story-run/types/completed-step.ts";
import type { CheckTier } from "../../checks/check-tier/check-tier.ts";
import type { DeclinedFinding } from "../../review/declined-finding/declined-finding.ts";
import type { AgentStep } from "../../agents/agent-step/agent-step.ts";
import type { StoryRunOutcome } from "../../drains/story-run-outcome/story-run-outcome.ts";
import { drainSummaryOf } from "./drain-summary-of.ts";
import type { ConsideredStory } from "./types/considered-story.ts";

const DRAINED: StoryRunOutcome = {
  kind: "drained",
  summary: "Recorded every agent call.",
};

const ASKS: StoryRunOutcome = {
  kind: "needs-human",
  reason: "the implementer asks: Which currency should totals use?",
};

const WAITS_ON_REPORT: SkipReason = {
  kind: "waiting",
  on: [
    {
      story: { id: "report", title: "Sum up a drain" },
      status: "needs-human",
    },
  ],
};

test("gives every story the drain considered, in drain order, each with how its story run ended or why it was skipped", () => {
  const summary = summaryOf({
    considered: [
      ran("ledger", DRAINED),
      skipped("export", { kind: "status-changed", status: "draft" }),
      ran("report", ASKS),
      skipped("total", WAITS_ON_REPORT),
    ],
  });

  expect(
    summary.stories.map((story) =>
      story.kind === "ran"
        ? [story.story.id, story.storyBranch, story.outcome]
        : [story.story.id, story.reason],
    ),
  ).toEqual([
    ["ledger", "story/accounting/ledger", DRAINED],
    ["export", { kind: "status-changed", status: "draft" }],
    ["report", "story/accounting/report", ASKS],
    ["total", WAITS_ON_REPORT],
  ]);
  expect(summary).toMatchObject({
    drain: "2026-12-14T103205Z",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
  });
});

test("gives a story's steps in a fixed order, the implementer, full checks, fixer, each lens in drain's order and the polisher, whatever order their lines come in", () => {
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED)],
    ledger: [
      call("ledger", "polisher", 9),
      call("ledger", "security", 7),
      call("ledger", "implementer", 1),
      checkRun("ledger", 2),
      call("ledger", "completeness", 5),
      call("ledger", "fixer", 3),
      checkRun("ledger", 4),
      call("ledger", "conventions", 6),
      checkRun("ledger", 10),
    ],
  });

  expect(stepsOf(summary, "ledger").map(stepLabel)).toEqual([
    "implementer",
    "full checks",
    "fixer",
    "completeness",
    "conventions",
    "security",
    "polisher",
  ]);
});

test("adds up each step's time, tokens and cost, counting its agent calls or check runs, and the story's total adds up its own lines alone", () => {
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED), ran("report", ASKS)],
    ledger: [
      call("ledger", "implementer", 1),
      call("ledger", "implementer", 2),
      checkRun("ledger", 3),
      call("report", "implementer", 1),
      checkRun("ledger", 4, { durationMs: 500 }),
      call("ledger", "fixer", 5),
    ],
  });

  const ledger = ranStory(summary, "ledger");
  expect(ledger.steps.map((step) => [stepLabel(step), step.totals])).toEqual([
    [
      "implementer",
      totals({ durationMs: 3_000, agentCalls: 2, tokens: 333, costUsd: 0.75 }),
    ],
    ["full checks", totals({ durationMs: 3_500, checkRuns: 2 })],
    [
      "fixer",
      totals({ durationMs: 5_000, agentCalls: 1, tokens: 555, costUsd: 1.25 }),
    ],
  ]);
  expect(ledger.total).toEqual(
    totals({
      durationMs: 11_500,
      agentCalls: 3,
      checkRuns: 2,
      tokens: 888,
      costUsd: 2,
    }),
  );
});

test("counts an agent call that reported no tokens, or no cost, as unknown, and adds up the figures that are known", () => {
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED)],
    ledger: [
      call("ledger", "implementer", 1),
      call("ledger", "implementer", 2, {
        tokens: null,
        costUsd: null,
        outcome: "failed",
      }),
      call("ledger", "implementer", 3, { costUsd: null }),
    ],
  });

  const expected = totals({
    durationMs: 6_000,
    agentCalls: 3,
    tokens: 444,
    costUsd: 0.25,
    unknownTokens: 1,
    unknownCost: 2,
  });
  expect(stepsOf(summary, "ledger").map((step) => step.totals)).toEqual([
    expected,
  ]);
  expect(ranStory(summary, "ledger").total).toEqual(expected);
});

test("groups a story's check runs by their check tier, the fast checks before the full", () => {
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED)],
    ledger: [
      checkRun("ledger", 1, { tier: "full" }),
      checkRun("ledger", 2, { tier: "fast" }),
      checkRun("ledger", 3, { tier: "full" }),
    ],
  });

  expect(
    stepsOf(summary, "ledger").map((step) => [stepLabel(step), step.totals]),
  ).toEqual([
    ["fast checks", totals({ durationMs: 2_000, checkRuns: 1 })],
    ["full checks", totals({ durationMs: 4_000, checkRuns: 2 })],
  ]);
});

test("links each agent call's transcript, with what the call came to, in the order the calls started, by the number that starts each file's name", () => {
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED)],
    ledger: [
      call("ledger", "fixer", 12),
      call("ledger", "fixer", 4, { outcome: "failed" }),
      call("ledger", "fixer", 9, { outcome: "ended-early" }),
    ],
  });

  expect(stepsOf(summary, "ledger")).toMatchObject([
    {
      step: "fixer",
      calls: [
        { transcript: "ledger/4-fixer.transcript.jsonl", outcome: "failed" },
        {
          transcript: "ledger/9-fixer.transcript.jsonl",
          outcome: "ended-early",
        },
        { transcript: "ledger/12-fixer.transcript.jsonl", outcome: "returned" },
      ],
    },
  ]);
});

test("gives the feature review's outcome and the findings it left as they are, with the time and tokens of its own lines, which name no story", () => {
  const deferred = [finding("conventions", 1, "design")];
  const declined = [
    { finding: finding("security", 1, "convention"), reason: "Out of scope." },
  ];
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED)],
    featureReview: {
      featureReviewBranch: "feature-review/accounting",
      outcome: { kind: "landed" },
      deferred,
      declined,
    },
    ledger: [
      call("ledger", "implementer", 1),
      call(null, "completeness", 1),
      call(null, "polisher", 4),
      checkRun(null, 5),
    ],
  });

  const review = summary.featureReview;
  if (review.kind !== "ran") throw new Error("The feature review didn't run.");
  expect(review).toMatchObject({
    featureReviewBranch: "feature-review/accounting",
    outcome: { kind: "landed" },
    left: { deferred, declined },
  });
  expect(review.steps.map(stepLabel)).toEqual([
    "full checks",
    "completeness",
    "polisher",
  ]);
  expect(review.total).toEqual(
    totals({
      durationMs: 10_000,
      agentCalls: 2,
      checkRuns: 1,
      tokens: 555,
      costUsd: 1.25,
    }),
  );
});

test.each<[string, readonly ConsideredStory[], string]>([
  [
    "no story drained",
    [ran("report", ASKS), skipped("total", WAITS_ON_REPORT)],
    "nothing-drained",
  ],
  ["no story ran", [skipped("total", WAITS_ON_REPORT)], "nothing-drained"],
  [
    "a story drained, so no lens in the config reviews a feature",
    [ran("ledger", DRAINED), ran("report", ASKS)],
    "no-lens",
  ],
])(
  "says why the feature review didn't run when %s",
  (_, considered, because) => {
    const summary = summaryOf({ considered, featureReview: undefined });

    expect(summary.featureReview).toEqual({ kind: "not-run", because });
  },
);

test("adds up every ledger line, each story's and the feature review's, for the whole drain", () => {
  const summary = summaryOf({
    considered: [ran("ledger", DRAINED), ran("report", ASKS)],
    ledger: [
      call("ledger", "implementer", 1),
      checkRun("ledger", 2),
      call("report", "implementer", 1, { tokens: null }),
      call(null, "security", 3, { costUsd: null }),
      checkRun(null, 4),
    ],
  });

  expect(summary.total).toEqual(
    totals({
      durationMs: 11_000,
      agentCalls: 3,
      checkRuns: 2,
      tokens: 444,
      costUsd: 0.5,
      unknownTokens: 1,
      unknownCost: 1,
    }),
  );
});

test("lists every finding triage deferred in a story's review rounds, round by round", () => {
  const naming = finding("conventions", 1, "design");
  const secret = finding("security", 1, "security");
  const gap = finding("completeness", 2, "design");
  const summary = summaryOf({
    considered: [
      ran("ledger", DRAINED, [
        reviewRound(1, { deferred: [naming, secret] }),
        polisherStep(1, []),
        reviewRound(2, { deferred: [gap] }),
      ]),
    ],
  });

  expect(ranStory(summary, "ledger").left).toEqual({
    deferred: [naming, secret, gap],
    declined: [],
  });
});

/** A finding the polisher declined in review round 1, with its reason. */
const DECLINED: DeclinedFinding = {
  finding: finding("security", 1, "convention"),
  reason: "The line's text is the story's own.",
};

test.each<[string, readonly CompletedStep[]]>([
  [
    "its lens reports it unresolved in the next round",
    [
      reviewRound(1, { polisher: [DECLINED.finding] }),
      polisherStep(1, [DECLINED]),
      reviewRound(2, {
        lenses: [
          { lens: "security", outcome: previous({ "security-1": false }) },
        ],
      }),
    ],
  ],
  [
    "its lens's agent call in the next round returned no result",
    [
      reviewRound(1, { polisher: [DECLINED.finding] }),
      polisherStep(1, [DECLINED]),
      reviewRound(2, {
        lenses: [
          {
            lens: "security",
            outcome: { kind: "failed", reason: "claude exited with code 1" },
          },
        ],
      }),
    ],
  ],
  [
    "there's no next round",
    [
      reviewRound(1, { polisher: [DECLINED.finding] }),
      polisherStep(1, [DECLINED]),
    ],
  ],
  [
    "only another lens reports its id resolved",
    [
      reviewRound(1, { polisher: [DECLINED.finding] }),
      polisherStep(1, [DECLINED]),
      reviewRound(2, {
        lenses: [
          { lens: "security", outcome: previous({}) },
          { lens: "conventions", outcome: previous({ "security-1": true }) },
        ],
      }),
    ],
  ],
  [
    "only a round after the next reports it resolved",
    [
      reviewRound(1, { polisher: [DECLINED.finding] }),
      polisherStep(1, [DECLINED]),
      reviewRound(2, {
        lenses: [
          { lens: "security", outcome: previous({ "security-1": false }) },
        ],
      }),
      polisherStep(2, []),
      reviewRound(3, {
        lenses: [
          { lens: "security", outcome: previous({ "security-1": true }) },
        ],
      }),
    ],
  ],
])(
  "leaves a finding the polisher declined for a person, with its reason, when %s",
  (_, steps) => {
    const summary = summaryOf({ considered: [ran("ledger", DRAINED, steps)] });

    expect(ranStory(summary, "ledger").left).toEqual({
      deferred: [],
      declined: [DECLINED],
    });
  },
);

test("leaves out a finding the polisher declined once its lens reports it resolved in the next round, and keeps the others it declined", () => {
  const naming: DeclinedFinding = {
    finding: finding("conventions", 2, "convention"),
    reason: "conventions-2 would add scope.",
  };
  const summary = summaryOf({
    considered: [
      ran("ledger", DRAINED, [
        reviewRound(1, { polisher: [DECLINED.finding, naming.finding] }),
        polisherStep(1, [DECLINED, naming]),
        reviewRound(2, {
          lenses: [
            {
              lens: "conventions",
              outcome: previous({ "conventions-2": false }),
            },
            { lens: "security", outcome: previous({ "security-1": true }) },
          ],
        }),
      ]),
    ],
  });

  expect(ranStory(summary, "ledger").left.declined).toEqual([naming]);
});

test("lists the findings left by a story that needs a human, under that story", () => {
  const naming = finding("conventions", 1, "design");
  const summary = summaryOf({
    considered: [
      ran(
        "ledger",
        {
          kind: "needs-human",
          reason: "its full checks fail the same way after the fixer",
        },
        [
          reviewRound(1, { polisher: [DECLINED.finding], deferred: [naming] }),
          polisherStep(1, [DECLINED]),
        ],
      ),
    ],
  });

  expect(ranStory(summary, "ledger").left).toEqual({
    deferred: [naming],
    declined: [DECLINED],
  });
});

/** A story run that ended so, after these steps. */
function ran(
  id: string,
  outcome: StoryRunOutcome,
  steps: Extract<ConsideredStory, { kind: "ran" }>["steps"] = [],
): ConsideredStory {
  return {
    kind: "ran",
    story: { id, title: `Story ${id}` },
    storyBranch: `story/accounting/${id}`,
    outcome,
    steps,
  };
}

/**
 * A story's review round, saved once its lenses settled, with each lens's
 * outcome and the findings triage deferred, and none for the polisher unless
 * it gives them.
 */
function reviewRound(
  round: number,
  {
    lenses = [],
    polisher = [],
    deferred = [],
  }: {
    lenses?: Extract<CompletedStep, { step: "review-round" }>["lenses"];
    polisher?: readonly Finding[];
    deferred?: readonly Finding[];
  },
): CompletedStep {
  return {
    step: "review-round",
    round,
    head: `head-${round}`,
    sandboxHead: `sandbox-head-${round}`,
    lenses,
    polisher,
    deferred,
    dropped: [],
    reopened: [],
  };
}

/**
 * The polisher's step that answered this review round, declining these
 * findings.
 */
function polisherStep(
  round: number,
  declined: readonly DeclinedFinding[],
): CompletedStep {
  return {
    step: "polisher",
    round,
    outcome: {
      kind: "returned",
      result: {
        dispositions: declined.map(({ finding: { id }, reason }) => ({
          findingId: id,
          outcome: "declined",
          reason,
        })),
      },
      commits: 1,
    },
    declined,
  };
}

/**
 * A lens's agent call in a re-review that found nothing new, and reported
 * its earlier findings, by id, resolved or not.
 */
function previous(
  resolved: Readonly<Record<string, boolean>>,
): AgentCallOutcome<LensResult> {
  return {
    kind: "returned",
    result: {
      findings: [],
      previous: Object.entries(resolved).map(([id, isResolved]) => ({
        id,
        resolved: isResolved,
      })),
    },
    commits: 0,
  };
}

/** A ready story the drain skipped, and why. */
function skipped(id: string, reason: SkipReason): ConsideredStory {
  return { kind: "skipped", story: { id, title: `Story ${id}` }, reason };
}

/** A lens's finding, numbered as drain numbers it, about `ledger.txt`. */
function finding(lens: Lens, n: number, category: Category): Finding {
  return {
    id: `${lens}-${n}`,
    lens,
    category,
    summary: `The ${lens} lens's finding ${n}.`,
    file: "ledger.txt",
    evidence: { source: "code", quote: "lines.slice(0, -1)" },
    suggestedFix: "",
  };
}

/**
 * An agent call's ledger line, the sandbox's `n`th run, in a story or the
 * feature review, with figures that grow with `n` unless it gives its own.
 */
function call(
  story: string | null,
  step: AgentStep,
  n: number,
  figures: Partial<
    Pick<
      Extract<LedgerLine, { kind: "agent-call" }>,
      "durationMs" | "tokens" | "costUsd" | "outcome"
    >
  > = {},
): LedgerLine {
  return {
    kind: "agent-call",
    drain: "2026-12-14T103205Z",
    feature: "accounting",
    story,
    step,
    model: "claude-opus-5-5",
    effort: "high",
    label: "",
    startedAt: `2026-12-14T10:${String(30 + n)}:00.000Z`,
    durationMs: n * 1_000,
    tokens: { input: n, output: n * 10, cacheRead: n * 100, cacheWrite: 0 },
    costUsd: n / 4,
    costBasis: "list",
    turns: n,
    compactions: 0,
    outcome: "returned",
    terminalReason: "completed",
    transcript: `${folderOf(story)}/${n}-${step}.transcript.jsonl`,
    leftovers: null,
    ...figures,
  };
}

/**
 * A check run's ledger line, of the check `tests`, the sandbox's `n`th run,
 * taking `n` seconds unless it gives its own time.
 */
function checkRun(
  story: string | null,
  n: number,
  {
    tier = "full",
    durationMs = n * 1_000,
  }: {
    tier?: CheckTier;
    durationMs?: number;
  } = {},
): LedgerLine {
  return {
    kind: "check-run",
    drain: "2026-12-14T103205Z",
    feature: "accounting",
    story,
    check: "tests",
    tier,
    label: "",
    startedAt: `2026-12-14T10:${String(30 + n)}:00.000Z`,
    durationMs,
    outcome: "passed",
    exitCode: 0,
    fingerprint: null,
    output: `${folderOf(story)}/${n}-${tier}-tests.log`,
  };
}

/** The folder of a story's, or the feature review's, transcripts and logs. */
function folderOf(story: string | null): string {
  return story ?? "_feature-review";
}

/** The story with this id, which ran. */
function ranStory(
  summary: ReturnType<typeof drainSummaryOf>,
  id: string,
): Extract<SummarizedStory, { kind: "ran" }> {
  const story = summary.stories.find((each) => each.story.id === id);
  if (story?.kind !== "ran") throw new Error(`${id} didn't run.`);
  return story;
}

/** The steps of the story with this id, which ran. */
function stepsOf(
  summary: ReturnType<typeof drainSummaryOf>,
  id: string,
): readonly StepTotals[] {
  return ranStory(summary, id).steps;
}

/** Totals with these figures, and 0 for every other. */
function totals(figures: Partial<Totals>): Totals {
  return {
    durationMs: 0,
    agentCalls: 0,
    checkRuns: 0,
    tokens: 0,
    costUsd: 0,
    unknownTokens: 0,
    unknownCost: 0,
    ...figures,
  };
}

/** A step's name, or its check tier's as `full checks`. */
function stepLabel(step: StepTotals): string {
  return step.kind === "agent-calls" ? step.step : `${step.tier} checks`;
}

/**
 * The accounting feature's drain summary, with no story, no feature review
 * and no ledger line unless the test gives its own.
 */
function summaryOf(
  given: Partial<Parameters<typeof drainSummaryOf>[0]>,
): ReturnType<typeof drainSummaryOf> {
  return drainSummaryOf({
    drain: "2026-12-14T103205Z",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    considered: [],
    featureReview: undefined,
    ledger: [],
    ...given,
  });
}
