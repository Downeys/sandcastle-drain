import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { Feature } from "../../domain/work/feature/feature.ts";
import { featureReviewCommitFor } from "../../domain/delivery/squash-commit/feature-review-commit-for.ts";
import { featureReviewLenses } from "../../domain/agents/lens/feature-review-lenses.ts";
import type { FeatureReviewOutcome } from "../../domain/review/feature-review-outcome/feature-review-outcome.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import type { CompletedStep } from "../../domain/drains/story-run/types/completed-step.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
import type { Git } from "../contracts/git/git.ts";
import { FEATURE_REVIEW_SANDBOX } from "./constants/feature-review-sandbox.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import type { FeatureReviewResult } from "./types/feature-review-result.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { fixLoop } from "../fix-loop/fix-loop.ts";
import { keepEarlierAttempt } from "../keep-earlier-attempt/keep-earlier-attempt.ts";
import { pathsOf } from "../../domain/review/changes/paths-of.ts";
import { polish } from "../polish/polish.ts";
import { reviewRound } from "../review-round/review-round.ts";
import { setupFailure } from "../../domain/checks/setup-run/setup-failure.ts";

/** What the feature review works with, past its feature and branch. */
type Context = {
  readonly featureBranch: string;
  /**
   * The latest run of each full check of the last story the drain drained,
   * which all passed.
   */
  readonly latest: readonly CheckRun[];
  readonly config: Config;
  readonly git: Git;
  readonly agentRunner: AgentRunner;
  readonly onEvent: (event: DrainFeatureEvent) => void;
};

/**
 * The feature review (GLOSSARY.md, ADR 0004): one review round of the whole
 * feature's changes since main, after the drain's last story, by every lens
 * the config names but UI/UX. It works on its own feature review branch, cut
 * from the feature branch, in a sandbox of its own. Its lenses get the full
 * check runs of the last story the drain drained, which ran on the tree the
 * feature branch holds.
 *
 * When triage routes findings to the polisher, setup runs if the config
 * names one, then the polish and the fix loop, with no re-review. Once the
 * checks pass, what the polisher changed lands on the feature branch as one
 * squash commit (ADR 0006).
 *
 * It keeps no state file: its steps are kept in memory, for the findings
 * it leaves for a person. With no lens that applies, there is no feature
 * review, and it gives back nothing.
 */
export async function featureReview(
  feature: Feature,
  context: Context,
): Promise<FeatureReviewResult | undefined> {
  const { featureBranch, git, onEvent } = context;
  if (featureReviewLenses(context.config.lenses).applying.length === 0) {
    return undefined;
  }
  const featureReviewBranch = `feature-review/${feature.slug}`;
  const steps: CompletedStep[] = [];
  const state = {
    completed: (step: CompletedStep): Promise<void> => {
      steps.push(step);
      return Promise.resolve();
    },
  };

  const cut = await cutBranch(featureReviewBranch, featureBranch, git);
  onEvent({
    kind: "feature-review-started",
    featureReviewBranch,
    ...(cut.kind === "cut" && cut.keptAs !== undefined
      ? { keptAs: cut.keptAs }
      : {}),
  });
  const outcome: FeatureReviewOutcome =
    cut.kind === "checked-out"
      ? {
          kind: "needs-human",
          reason: `its earlier branch, ${featureReviewBranch}, is checked out in ${cut.worktree}`,
        }
      : await reviewAndLand(feature, featureReviewBranch, state, context);
  onEvent({
    kind: "feature-review-ended",
    featureReviewBranch,
    featureBranch,
    outcome,
  });
  return {
    featureReviewBranch,
    outcome,
    deferred: steps.flatMap((step) =>
      step.step === "review-round" ? step.deferred : [],
    ),
    declined: steps.flatMap((step) =>
      step.step === "polisher" ? step.declined : [],
    ),
  };
}

/** The polish whose checks passed, to land on the feature branch. */
type Polished = {
  readonly kind: "polished";
  /** The findings sent to the polisher, in triage's order. */
  readonly findings: readonly Finding[];
  /** The polisher's answer to each of them. */
  readonly dispositions: readonly Disposition[];
  /** The subject the polisher proposes for the commit of its fixes. */
  readonly subject?: string;
};

/**
 * Reviews the feature in its own sandbox on the feature review branch, and
 * lands the polish, if any, on the feature branch once its sandbox closes.
 */
async function reviewAndLand(
  feature: Feature,
  featureReviewBranch: string,
  state: Pick<StoryRunState, "completed">,
  context: Context,
): Promise<FeatureReviewOutcome> {
  const { featureBranch, git, agentRunner } = context;
  const opening = await agentRunner.openSandbox({
    id: FEATURE_REVIEW_SANDBOX,
    branch: featureReviewBranch,
  });
  if (opening.kind === "unavailable") {
    return {
      kind: "needs-human",
      reason: `its sandbox didn't open: ${opening.reason}`,
    };
  }
  const { sandbox } = opening;
  let polished: Polished | FeatureReviewOutcome;
  try {
    polished = await reviewAndPolish(
      sandbox,
      feature,
      featureReviewBranch,
      state,
      context,
    );
  } finally {
    // Also when a step throws: the error stops the drain.
    await sandbox.close();
  }
  if (polished.kind !== "polished") return polished;

  const unlanded = await git.changes(featureReviewBranch, featureBranch);
  if (unlanded.files.length === 0) return { kind: "nothing-to-land" };
  const squash = await git.squashBranch(
    featureReviewBranch,
    featureBranch,
    featureReviewCommitFor({ feature: feature.slug, ...polished }),
  );
  switch (squash.kind) {
    case "squashed":
      return { kind: "landed" };
    case "diverged":
      return {
        kind: "needs-human",
        reason: `its polish didn't land: ${featureBranch} moved while it ran`,
      };
    case "checked-out":
      return {
        kind: "needs-human",
        reason: `its polish didn't land: ${featureBranch} is checked out in ${squash.worktree}`,
      };
    default:
      throw new Error(
        `A branch squash of an unknown kind: ${JSON.stringify(squash satisfies never)}`,
      );
  }
}

/**
 * The feature review's round, then, when it sends findings to the polisher,
 * setup, the polish and the fix loop, in the feature review's sandbox.
 */
async function reviewAndPolish(
  sandbox: StorySandbox,
  feature: Feature,
  featureReviewBranch: string,
  state: Pick<StoryRunState, "completed">,
  { latest, config, git, onEvent }: Context,
): Promise<Polished | FeatureReviewOutcome> {
  const work = {
    feature: { title: feature.title, description: feature.description },
  };
  // The feature's changes since it left main: what the lenses review, the
  // files triage's design rule checks, and the bounds of the polisher's work.
  const changes = await git.changes(featureReviewBranch, "main");
  const review = await reviewRound(sandbox, {
    work,
    round: 1,
    lenses: featureReviewLenses(config.lenses),
    changes,
    storyFiles: pathsOf(changes),
    earlierOf: () => [],
    numberFrom: () => 1,
    latest,
    config,
    state,
    onEvent,
  });
  switch (review.kind) {
    case "reviewed":
      return { kind: "nothing-to-land" };
    case "needs-human":
      return review;
    case "polish":
      break;
    default:
      throw new Error(
        `A review round's end of an unknown kind: ${JSON.stringify(review satisfies never)}`,
      );
  }
  // The lenses reviewed the feature branch's tree, whose checks passed, so
  // setup runs only for the polisher and the fix loop.
  if (config.setup !== undefined) {
    const run = await sandbox.checks.runSetup(config.setup);
    onEvent({ kind: "setup-ended", story: null, run });
    if (run.outcome.kind === "failed") {
      return {
        kind: "needs-human",
        reason: setupFailure(run.outcome.exitCode, run.output),
      };
    }
  }
  const polished = await polish(sandbox, {
    work,
    findings: review.findings,
    round: 1,
    changes,
    config,
    state,
    onEvent,
  });
  if (polished.kind === "needs-human") return polished;
  const fixed = await fixLoop(sandbox, {
    work,
    fullChecks: config.checks.full,
    settings: config.steps.fixer,
    state,
    onEvent,
  });
  if (fixed.kind === "needs-human") return fixed;
  return {
    kind: "polished",
    findings: review.findings,
    dispositions: polished.dispositions,
    ...(polished.subject === undefined ? {} : { subject: polished.subject }),
  };
}

/**
 * Cuts the feature review branch from the feature branch, keeping one an
 * earlier drain left as its first free attempt name (ADR 0006), unless a
 * worktree has it checked out.
 */
async function cutBranch(
  featureReviewBranch: string,
  featureBranch: string,
  git: Git,
): Promise<
  | { readonly kind: "cut"; readonly keptAs?: string }
  | { readonly kind: "checked-out"; readonly worktree: string }
> {
  const cut = await git.createBranch(featureReviewBranch, featureBranch);
  switch (cut.kind) {
    case "created":
      return { kind: "cut" };
    case "exists": {
      const kept = await keepEarlierAttempt(featureReviewBranch, git);
      if (kept.kind === "checked-out") return kept;
      const again = await git.createBranch(featureReviewBranch, featureBranch);
      if (again.kind !== "created") {
        throw new Error(
          `${featureReviewBranch} was kept as ${kept.keptAs}, but cutting it again from ${featureBranch} came to ${again.kind}.`,
        );
      }
      return { kind: "cut", keptAs: kept.keptAs };
    }
    case "missing-base":
      // The drain landed a story on the feature branch moments ago.
      throw new Error(
        `${featureBranch} is gone, so ${featureReviewBranch} can't be cut from it.`,
      );
    default:
      throw new Error(
        `A branch creation of an unknown kind: ${JSON.stringify(cut satisfies never)}`,
      );
  }
}
