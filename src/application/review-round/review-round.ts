import { afterReviewRound } from "../../domain/review/after-review-round/after-review-round.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { Changes } from "../../domain/review/changes/changes.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import type { Lens } from "../../domain/agents/lens/lens.ts";
import type { LensResult } from "../../domain/agents/lens-result/lens-result.ts";
import { reopenedFindings } from "../../domain/review/earlier-finding/reopened-findings.ts";
import { triage } from "../../domain/review/triage/triage.ts";
import type { EarlierFinding } from "../../domain/review/earlier-finding/earlier-finding.ts";
import type { NotApplicableLens } from "../../domain/agents/lens/types/not-applicable-lens.ts";
import type { LensInput } from "../contracts/agent-runner/types/lens-input.ts";
import type { StoryOrFeature } from "../contracts/agent-runner/types/story-or-feature.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
import { RESULT_RETRIES } from "../with-result-retries/constants/result-retries.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { headingOf } from "../utils/heading-of.ts";
import { withResultRetries } from "../with-result-retries/with-result-retries.ts";
import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";

/** A lens's step, once its last agent call has settled. */
type LensStep = {
  readonly lens: Lens;
  readonly outcome: AgentCallOutcome<LensResult>;
  readonly session?: string;
};

/**
 * A story's review round (GLOSSARY.md, ADR 0004, ADR 0005): its first, or a
 * re-review, or the feature review's one round. The lenses that apply review
 * the changes together, each in a lens copy of its own and with its own step
 * settings, and each with its result retries. drain waits for every lens to settle, then removes the
 * copies, reopens each earlier finding the polisher said it fixed that its
 * lens reports unresolved, triages the new findings, and saves the round as
 * one step.
 *
 * The story needs a human when no lens copies can be added, or when any lens
 * has a problem. A round that sends findings to the polisher gives them
 * back, the triage's then the reopened ones, to be polished. A round with no
 * lens that applies reviews nothing.
 *
 * A lens that throws stops the round once every other lens has settled: the
 * copies are removed, and the first error is thrown again.
 */
export async function reviewRound(
  sandbox: StorySandbox,
  {
    work,
    round,
    lenses: { applying, notApplicable },
    changes,
    storyFiles,
    earlierOf,
    numberFrom,
    latest,
    config,
    state,
    onEvent,
  }: {
    /** The story the lenses review, or the feature in the feature review. */
    readonly work: StoryOrFeature;
    /** Which round: 1 for the story's first, then each re-review. */
    readonly round: number;
    /**
     * The config's lenses that review the story in this round, in its
     * order, and its other lenses, with why they don't.
     */
    readonly lenses: {
      readonly applying: readonly Lens[];
      readonly notApplicable: readonly NotApplicableLens[];
    };
    /**
     * The changes the lenses review: the story's in round 1, and in a
     * re-review those since the previous round, from the commit the sandbox
     * reviewed then.
     */
    readonly changes: Changes;
    /**
     * The files the story changed since it left the feature branch, or the
     * feature since it left main, by path, against which triage routes a
     * design finding.
     */
    readonly storyFiles: readonly string[];
    /** A lens's findings that the previous round sent to the polisher. */
    readonly earlierOf: (lens: Lens) => readonly EarlierFinding[];
    /** The number of a lens's first finding in this round. */
    readonly numberFrom: (lens: Lens) => number;
    /** The latest run of each full check, which all passed. */
    readonly latest: readonly CheckRun[];
    readonly config: Config;
    /** Where each step it completes is saved. */
    readonly state: Pick<StoryRunState, "completed">;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<
  | { readonly kind: "reviewed" }
  | {
      readonly kind: "polish";
      /**
       * The findings for the polisher: those triage routed to it, in its
       * order, then the reopened ones.
       */
      readonly findings: readonly Finding[];
      /** The story branch's tip on the host, whose changes the round reviewed. */
      readonly head: string;
      /** The sandbox's commit that the round's lens copies were cut from. */
      readonly sandboxHead: string;
      /**
       * Every new finding the round's lenses returned, triaged anywhere, by
       * which later rounds number theirs.
       */
      readonly reported: readonly Finding[];
    }
  | NeedsHuman
> {
  const heading = headingOf(work);
  if (applying.length === 0) return { kind: "reviewed" };
  onEvent({
    kind: "review-round-started",
    story: heading,
    round,
    lenses: applying,
    notApplicable,
  });
  const added = await sandbox.addLensCopies(applying);
  if (added.kind === "failed") {
    return {
      kind: "needs-human",
      reason: `its lens copies couldn't be added: ${added.reason}`,
    };
  }
  const { copies } = added;
  for (const lens of applying) {
    onEvent({
      kind: "step-started",
      story: heading,
      step: lens,
      settings: config.steps.lenses[lens],
    });
  }
  // Every lens settles before the copies go, so none is removed under a
  // running agent.
  const settled = await Promise.allSettled(
    applying.map(async (lens): Promise<LensStep> => {
      const settings = config.steps.lenses[lens];
      const input: LensInput = {
        ...work,
        round,
        changes,
        fullChecks: latest,
        numberFrom: numberFrom(lens),
        earlier: earlierOf(lens),
      };
      const { outcome, session } = await withResultRetries(
        () => copies.runLens(lens, input, settings),
        (retry) => copies.retryLens(lens, input, retry, settings),
        {
          onCall: (call) => {
            onEvent({
              kind: "agent-call-ended",
              story: heading,
              step: lens,
              settings,
              call,
            });
          },
          onRetry: (retry, problem) => {
            onEvent({
              kind: "result-retry-started",
              story: heading,
              step: lens,
              retry,
              retries: RESULT_RETRIES,
              problem,
            });
          },
        },
      );
      return { lens, outcome, ...(session === undefined ? {} : { session }) };
    }),
  );
  const steps: LensStep[] = [];
  for (const each of settled) {
    if (each.status === "rejected") {
      // The lens's error is the one that counts, so an error removing the
      // copies is dropped.
      await copies.remove().catch(() => undefined);
      throw each.reason;
    }
    steps.push(each.value);
  }
  await copies.remove();

  for (const { lens, outcome } of steps) {
    onEvent({ kind: "step-ended", story: heading, step: lens, call: outcome });
  }
  const reported = steps.flatMap(({ outcome }) =>
    outcome.kind === "returned" ? outcome.result.findings : [],
  );
  const reopened = steps.flatMap(({ lens, outcome }) =>
    outcome.kind === "returned"
      ? reopenedFindings(earlierOf(lens), outcome.result.earlier)
      : [],
  );
  const routed = triage(reported, storyFiles);
  await state.completed({
    step: "review-round",
    round,
    head: changes.head,
    sandboxHead: copies.sandboxHead,
    lenses: steps,
    ...routed,
    reopened,
  });
  onEvent({
    kind: "review-round-ended",
    story: heading,
    round,
    triage: routed,
    reopened,
  });

  const next = afterReviewRound({
    lenses: steps.map(({ lens, outcome }) => ({ lens, call: outcome })),
    triage: routed,
    reopened,
  });
  switch (next.kind) {
    case "reviewed":
    case "needs-human":
      return next;
    case "polish":
      return {
        kind: "polish",
        findings: next.findings,
        head: changes.head,
        sandboxHead: copies.sandboxHead,
        reported,
      };
    default:
      throw new Error(
        `A review round's next move of an unknown kind: ${JSON.stringify(next satisfies never)}`,
      );
  }
}
