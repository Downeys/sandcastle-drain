import { storyHeadingOf } from "../../domain/work/story/story-heading-of.ts";
import { afterImplementer } from "../../domain/agents/implementer-result/after-implementer.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import { setupFailure } from "../../domain/checks/setup-run/setup-failure.ts";
import { storyCommitFor } from "../../domain/delivery/squash-commit/story-commit-for.ts";
import type { StoryRunOutcome } from "../../domain/drains/story-run-outcome/story-run-outcome.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { Feature } from "../../domain/work/feature/feature.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { ImplementerInput } from "../contracts/agent-runner/types/implementer-input.ts";
import type { Git } from "../contracts/git/git.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import { fixLoop } from "../fix-loop/fix-loop.ts";
import { keepEarlierAttempt } from "../keep-earlier-attempt/keep-earlier-attempt.ts";
import { reviewLoop } from "../review-loop/review-loop.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { RESULT_RETRIES } from "../with-result-retries/constants/result-retries.ts";
import { withResultRetries } from "../with-result-retries/with-result-retries.ts";

/**
 * One story run (GLOSSARY.md), on its own story branch and sandbox. Gives
 * back how it ended, and once its work has landed, the latest run of each of
 * its full checks.
 */
export async function runStory(
  story: Story,
  storyBranch: string,
  {
    feature,
    featureBranch,
    drainedStories,
    config,
    git,
    agentRunner,
    state,
    onEvent,
  }: {
    readonly feature: Feature;
    readonly featureBranch: string;
    readonly drainedStories: ImplementerInput["drainedStories"];
    readonly config: Config;
    readonly git: Git;
    readonly agentRunner: AgentRunner;
    /** The story run's state, which saves each step it completes. */
    readonly state: StoryRunState;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<{
  readonly outcome: StoryRunOutcome;
  readonly latest?: readonly CheckRun[];
}> {
  const heading = storyHeadingOf(story);
  const cut = await git.createBranch(storyBranch, featureBranch);
  switch (cut.kind) {
    case "created":
      break;
    case "exists": {
      // A story set back to ready starts fresh (ADR 0006).
      const kept = await keepEarlierAttempt(storyBranch, git);
      if (kept.kind === "checked-out") {
        return {
          outcome: {
            kind: "needs-human",
            reason: `its earlier story branch, ${storyBranch}, is checked out in ${kept.worktree}`,
          },
        };
      }
      onEvent({
        kind: "earlier-attempt-kept",
        story: heading,
        storyBranch,
        keptAs: kept.keptAs,
      });
      const again = await git.createBranch(storyBranch, featureBranch);
      if (again.kind !== "created") {
        throw new Error(
          `${storyBranch} was kept as ${kept.keptAs}, but cutting it again from ${featureBranch} came to ${again.kind}.`,
        );
      }
      break;
    }
    case "missing-base":
      // The drain cut or found the feature branch moments ago.
      throw new Error(
        `${featureBranch} is gone, so ${storyBranch} can't be cut from it.`,
      );
    default:
      throw new Error(
        `A branch creation of an unknown kind: ${JSON.stringify(cut satisfies never)}`,
      );
  }

  const opening = await agentRunner.openSandbox({
    id: story.id,
    branch: storyBranch,
  });
  if (opening.kind === "unavailable") {
    return {
      outcome: {
        kind: "needs-human",
        reason: `its sandbox didn't open: ${opening.reason}`,
      },
    };
  }
  const { sandbox } = opening;
  const settings = config.steps.implementer;
  let outcome: StoryRunOutcome;
  let latest: readonly CheckRun[] | undefined;
  try {
    if (config.setup !== undefined) {
      const run = await sandbox.checks.runSetup(config.setup);
      onEvent({ kind: "setup-ended", story: heading, run });
      if (run.outcome.kind === "failed") {
        return {
          outcome: {
            kind: "needs-human",
            reason: setupFailure(run.outcome.exitCode, run.output),
          },
        };
      }
    }
    onEvent({
      kind: "step-started",
      story: heading,
      step: "implementer",
      settings,
    });
    const { outcome: call, session } = await withResultRetries(
      () =>
        sandbox.runImplementer(
          {
            feature: { title: feature.title, description: feature.description },
            story,
            drainedStories,
            fastChecks: config.checks.fast,
          },
          settings,
        ),
      (retry) => sandbox.retryImplementer(retry, settings),
      {
        onCall: (agentCall) => {
          onEvent({
            kind: "agent-call-ended",
            story: heading,
            step: "implementer",
            settings,
            call: agentCall,
          });
        },
        onRetry: (retry, problem) => {
          onEvent({
            kind: "result-retry-started",
            story: heading,
            step: "implementer",
            retry,
            retries: RESULT_RETRIES,
            problem,
          });
        },
      },
    );
    onEvent({ kind: "step-ended", story: heading, step: "implementer", call });
    await state.completed({
      step: "implementer",
      outcome: call,
      ...(session === undefined ? {} : { session }),
    });
    outcome = afterImplementer(call);
    if (outcome.kind === "drained") {
      const fixed = await fixLoop(sandbox, {
        work: { story },
        fullChecks: config.checks.full,
        settings: config.steps.fixer,
        state,
        onEvent,
      });
      const after =
        fixed.kind === "needs-human"
          ? fixed
          : await reviewLoop(sandbox, {
              story,
              storyBranch,
              featureBranch,
              latest: fixed.latest,
              config,
              git,
              state,
              onEvent,
            });
      if (after.kind === "needs-human") {
        outcome = { kind: "needs-human", reason: after.reason };
      } else {
        latest = after.latest;
      }
    }
  } finally {
    // Also when a step throws: the error stops the drain.
    await sandbox.close();
  }
  if (outcome.kind !== "drained") return { outcome };

  // A story is drained once its work has landed on the feature branch.
  const squash = await git.squashBranch(
    storyBranch,
    featureBranch,
    storyCommitFor(story, outcome),
  );
  switch (squash.kind) {
    case "squashed":
      return { outcome, ...(latest === undefined ? {} : { latest }) };
    case "diverged":
      return {
        outcome: {
          kind: "needs-human",
          reason: `its work didn't land: ${featureBranch} moved while it ran`,
        },
      };
    case "checked-out":
      return {
        outcome: {
          kind: "needs-human",
          reason: `its work didn't land: ${featureBranch} is checked out in ${squash.worktree}`,
        },
      };
    default:
      throw new Error(
        `A branch squash of an unknown kind: ${JSON.stringify(squash satisfies never)}`,
      );
  }
}
