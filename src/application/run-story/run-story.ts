import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { storyHeadingOf } from "../../domain/work/story/story-heading-of.ts";
import { afterImplementer } from "../../domain/agents/implementer-result/after-implementer.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import { storyCommitFor } from "../../domain/delivery/squash-commit/story-commit-for.ts";
import type { StoryRunOutcome } from "../../domain/drains/story-run-outcome/story-run-outcome.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { Feature } from "../../domain/work/feature/feature.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { ImplementerInput } from "../contracts/agent-runner/types/implementer-input.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
import type { Git } from "../contracts/git/git.ts";
import { fixLoop } from "../fix-loop/fix-loop.ts";
import { reviewLoop } from "../review-loop/review-loop.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { RESULT_RETRIES } from "../with-result-retries/constants/result-retries.ts";
import { withResultRetries } from "../with-result-retries/with-result-retries.ts";
import { cutBranch } from "../utils/cut-branch.ts";
import { landSquashCommit } from "../utils/land-squash-commit.ts";
import { setUpSandbox } from "../utils/set-up-sandbox.ts";
import { withSandbox } from "../utils/with-sandbox.ts";

/** What one story run works with, past its story and story branch. */
type Context = {
  readonly feature: Feature;
  readonly featureBranch: string;
  readonly drainedStories: ImplementerInput["drainedStories"];
  readonly config: Config;
  readonly git: Git;
  readonly agentRunner: AgentRunner;
  /** The story run's state, which saves each step it completes. */
  readonly state: StoryRunState;
  readonly onEvent: (event: DrainEvent) => void;
};

/**
 * One story run (GLOSSARY.md), on its own story branch and sandbox. Gives
 * back how it ended, and once its work has landed, the latest run of each of
 * its full checks.
 */
export async function runStory(
  story: Story,
  storyBranch: string,
  context: Context,
): Promise<{
  readonly outcome: StoryRunOutcome;
  readonly latest?: readonly CheckRun[];
}> {
  const { featureBranch, git, agentRunner, onEvent } = context;
  // A story set back to ready starts fresh (ADR 0006).
  const cut = await cutBranch(storyBranch, featureBranch, git);
  if (cut.kind === "checked-out") {
    return {
      outcome: {
        kind: "needs-human",
        reason: `its earlier story branch, ${storyBranch}, is checked out in ${cut.worktree}`,
      },
    };
  }
  if (cut.keptAs !== undefined) {
    onEvent({
      kind: "earlier-attempt-kept",
      story: storyHeadingOf(story),
      storyBranch,
      keptAs: cut.keptAs,
    });
  }

  const ran = await withSandbox(
    agentRunner,
    { id: story.id, branch: storyBranch },
    (sandbox) => implementAndReview(sandbox, story, storyBranch, context),
  );
  if (ran.kind !== "drained") return { outcome: ran };
  const { latest, ...outcome } = ran;

  // A story is drained once its work has landed on the feature branch.
  const landing = await landSquashCommit(
    storyBranch,
    featureBranch,
    storyCommitFor(story, outcome),
    git,
  );
  return landing.kind === "landed" ? { outcome, latest } : { outcome: landing };
}

/**
 * The story's setup, implementer, fix loop and review loop, in its sandbox.
 * Gives back the implementer's drained outcome, with the latest run of each
 * full check once they all pass after the last step, or why the story needs
 * a human.
 */
async function implementAndReview(
  sandbox: StorySandbox,
  story: Story,
  storyBranch: string,
  {
    feature,
    featureBranch,
    drainedStories,
    config,
    git,
    state,
    onEvent,
  }: Context,
): Promise<
  | (Extract<StoryRunOutcome, { kind: "drained" }> & {
      readonly latest: readonly CheckRun[];
    })
  | NeedsHuman
> {
  const heading = storyHeadingOf(story);
  const setUp = await setUpSandbox(sandbox, {
    setup: config.setup,
    story: heading,
    onEvent,
  });
  if (setUp.kind === "needs-human") return setUp;

  const settings = config.steps.implementer;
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
  const outcome = afterImplementer(call);
  if (outcome.kind === "needs-human") return outcome;
  const fixed = await fixLoop(sandbox, {
    work: { story },
    fullChecks: config.checks.full,
    settings: config.steps.fixer,
    state,
    onEvent,
  });
  if (fixed.kind === "needs-human") return fixed;
  const reviewed = await reviewLoop(sandbox, {
    story,
    storyBranch,
    featureBranch,
    latest: fixed.latest,
    config,
    git,
    state,
    onEvent,
  });
  if (reviewed.kind === "needs-human") return reviewed;
  return { ...outcome, latest: reviewed.latest };
}
