import type { DrainSummary } from "./drain-summary.ts";
import type { LeftFindings } from "./types/left-findings.ts";
import type { StepTotals } from "./types/step-totals.ts";
import type { SummarizedFeatureReview } from "./types/summarized-feature-review.ts";
import type { SummarizedStory } from "./types/summarized-story.ts";
import type { Totals } from "./types/totals.ts";
import type { FeatureReviewOutcome } from "../../review/feature-review-outcome/feature-review-outcome.ts";
import type { Finding } from "../../review/finding/finding.ts";
import type { LedgerLine } from "../ledger-line/ledger-line.ts";
import { LENSES } from "../../agents/lens/constants/lenses.ts";
import type { CompletedStep } from "../../drains/story-run/types/completed-step.ts";
import type { CheckTier } from "../../checks/check-tier/check-tier.ts";
import type { DeclinedFinding } from "../../review/declined-finding/declined-finding.ts";
import type { AgentStep } from "../../agents/agent-step/agent-step.ts";
import type { ConsideredStory } from "./types/considered-story.ts";

/**
 * Where a step's agent calls, or a check tier's check runs, go among a
 * story's steps: in the order a story run's steps first run, with the lenses
 * in drain's order, since lenses end in whatever order they finish.
 */
const STEP_ORDER: readonly (
  | { readonly kind: "agent-calls"; readonly step: AgentStep }
  | { readonly kind: "check-runs"; readonly tier: CheckTier }
)[] = [
  { kind: "agent-calls", step: "implementer" },
  { kind: "check-runs", tier: "fast" },
  { kind: "check-runs", tier: "full" },
  { kind: "agent-calls", step: "fixer" },
  ...LENSES.map((step) => ({ kind: "agent-calls", step }) as const),
  { kind: "agent-calls", step: "polisher" },
];

/**
 * The drain summary (GLOSSARY.md) of a drain that ran to its end: each story
 * it considered, with the findings its story run left for a person, the
 * feature review, and the time and tokens of each, from the drain's ledger
 * lines (ADR 0008). A story's lines name it, and the feature review's name
 * no story.
 */
export function drainSummaryOf({
  drain,
  feature,
  featureBranch,
  considered,
  featureReview,
  ledger,
}: {
  /** The drain's id. */
  readonly drain: string;
  readonly feature: { readonly slug: string; readonly title: string };
  readonly featureBranch: string;
  /** Every ready story the drain considered, in drain order. */
  readonly considered: readonly ConsideredStory[];
  /** What the feature review came to, or `undefined` if it didn't run. */
  readonly featureReview:
    | {
        readonly featureReviewBranch: string;
        readonly outcome: FeatureReviewOutcome;
        readonly deferred: readonly Finding[];
        readonly declined: readonly DeclinedFinding[];
      }
    | undefined;
  /** Every ledger line of the drain's agent calls and check runs. */
  readonly ledger: readonly LedgerLine[];
}): DrainSummary {
  return {
    drain,
    feature,
    featureBranch,
    stories: considered.map((story): SummarizedStory => {
      if (story.kind === "skipped") return story;
      const lines = ledger.filter((line) => line.story === story.story.id);
      return {
        kind: "ran",
        story: story.story,
        storyBranch: story.storyBranch,
        outcome: story.outcome,
        left: leftOf(story.steps),
        steps: stepsOf(lines),
        total: totalsOf(lines),
      };
    }),
    featureReview: summarizedFeatureReview(featureReview, {
      considered,
      ledger,
    }),
    total: totalsOf(ledger),
  };
}

/**
 * The findings a story run left for a person (ADR 0005): each review round's
 * deferred findings, then each polish's declined findings, less each one its
 * lens reports resolved in the next review round. Only that round asks the
 * lens about it, since a re-running lens is told of the previous round's
 * findings alone. A declined finding isn't reopened, whatever its lens says.
 */
function leftOf(steps: readonly CompletedStep[]): LeftFindings {
  const rounds = steps.flatMap((step) =>
    step.step === "review-round" ? [step] : [],
  );
  return {
    deferred: rounds.flatMap(({ deferred }) => deferred),
    declined: steps.flatMap((step) => {
      if (step.step !== "polisher") return [];
      const next = rounds.find(({ round }) => round === step.round + 1);
      return step.declined.filter(
        ({ finding }) => next === undefined || !resolvedIn(next, finding),
      );
    }),
  };
}

/** Whether a finding's lens reports it resolved in this review round. */
function resolvedIn(
  round: Extract<CompletedStep, { step: "review-round" }>,
  finding: Finding,
): boolean {
  return round.lenses.some(
    ({ lens, outcome }) =>
      lens === finding.lens &&
      outcome.kind === "returned" &&
      outcome.result.previous.some(
        ({ id, resolved }) => id === finding.id && resolved,
      ),
  );
}

/**
 * The feature review with the time and tokens of its lines, which name no
 * story. It has one review round and no re-review, so every finding it
 * declined stays declined. A drain runs it once a story has drained, with
 * the lenses in the config that review a feature, so when it didn't run,
 * that says why.
 */
function summarizedFeatureReview(
  featureReview: Parameters<typeof drainSummaryOf>[0]["featureReview"],
  {
    considered,
    ledger,
  }: {
    readonly considered: readonly ConsideredStory[];
    readonly ledger: readonly LedgerLine[];
  },
): SummarizedFeatureReview {
  if (featureReview === undefined) {
    const drained = considered.some(
      (story) => story.kind === "ran" && story.outcome.kind === "drained",
    );
    return {
      kind: "not-run",
      because: drained ? "no-lens" : "nothing-drained",
    };
  }
  const { featureReviewBranch, outcome, deferred, declined } = featureReview;
  const lines = ledger.filter((line) => line.story === null);
  return {
    kind: "ran",
    featureReviewBranch,
    outcome,
    left: { deferred, declined },
    steps: stepsOf(lines),
    total: totalsOf(lines),
  };
}

/** The time and tokens of each step that has lines, in the fixed order. */
function stepsOf(lines: readonly LedgerLine[]): readonly StepTotals[] {
  return STEP_ORDER.flatMap((place): StepTotals[] => {
    const own = lines.filter((line) =>
      place.kind === "agent-calls"
        ? line.kind === "agent-call" && line.step === place.step
        : line.kind === "check-run" && line.tier === place.tier,
    );
    if (own.length === 0) return [];
    const totals = totalsOf(own);
    if (place.kind === "check-runs") return [{ ...place, totals }];
    const calls = own
      .flatMap((line) =>
        line.kind === "agent-call"
          ? [{ transcript: line.transcript, outcome: line.outcome }]
          : [],
      )
      .toSorted((a, b) => runOf(a.transcript) - runOf(b.transcript));
    return [{ ...place, calls, totals }];
  });
}

/**
 * The sandbox's run counter that starts a transcript's file name, such as 4
 * for `ledger/4-fixer.transcript.jsonl`, so the calls sort in the order they
 * started. A name without one sorts last.
 */
function runOf(transcript: string): number {
  const name = transcript.slice(transcript.lastIndexOf("/") + 1);
  const digits = /^\d+/u.exec(name)?.[0];
  return digits === undefined ? Number.MAX_SAFE_INTEGER : Number(digits);
}

/** The time and tokens of these lines, added up. */
function totalsOf(lines: readonly LedgerLine[]): Totals {
  return lines.reduce(
    (sum, line): Totals =>
      line.kind === "check-run"
        ? {
            ...sum,
            durationMs: sum.durationMs + line.durationMs,
            checkRuns: sum.checkRuns + 1,
          }
        : {
            ...sum,
            durationMs: sum.durationMs + line.durationMs,
            agentCalls: sum.agentCalls + 1,
            tokens: sum.tokens + tokensOf(line.tokens),
            costUsd: sum.costUsd + (line.costUsd ?? 0),
            unknownTokens: sum.unknownTokens + (line.tokens === null ? 1 : 0),
            unknownCost: sum.unknownCost + (line.costUsd === null ? 1 : 0),
          },
    NONE,
  );
}

/** An agent call's tokens, every kind added up. */
function tokensOf(
  tokens: Extract<LedgerLine, { kind: "agent-call" }>["tokens"],
): number {
  if (tokens === null) return 0;
  const { input, output, cacheRead, cacheWrite } = tokens;
  return input + output + cacheRead + cacheWrite;
}

const NONE: Totals = {
  durationMs: 0,
  agentCalls: 0,
  checkRuns: 0,
  tokens: 0,
  costUsd: 0,
  unknownTokens: 0,
  unknownCost: 0,
};
