import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { lensesThatApply } from "../../domain/agents/lens/lenses-that-apply.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import { pathsOf } from "../../domain/review/changes/paths-of.ts";
import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import { earlierFindings } from "../../domain/review/earlier-finding/earlier-findings.ts";
import { reReview } from "../../domain/review/re-review/re-review.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
import type { Clock } from "../contracts/clock/clock.ts";
import type { Git } from "../contracts/git/git.ts";
import { fixLoop } from "../fix-loop/fix-loop.ts";
import { polish } from "../polish/polish.ts";
import { reviewRound } from "../review-round/review-round.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import type { FixLoopOutcome } from "../fix-loop/types/fix-loop-outcome.ts";

/**
 * The review loop (GLOSSARY.md, ADR 0004) of a story whose full checks pass
 * after its implementer: a review round, and when the round sends findings
 * to the polisher, the polish and a fresh fix loop, with its own fixer runs
 * and session. Then up to two re-reviews, each of what changed since the
 * previous round, each followed in turn by its polish and fix loop. The loop
 * ends with a round that sends the polisher nothing, after the last
 * re-review's fix loop, or when nothing changed since the previous round.
 *
 * Gives back `green` once the full checks pass after the last step, with
 * their latest runs, or why the story needs a human.
 */
export async function reviewLoop(
  sandbox: StorySandbox,
  {
    story,
    storyBranch,
    featureBranch,
    latest: passed,
    config,
    git,
    state,
    clock,
    onEvent,
  }: {
    readonly story: Story;
    readonly storyBranch: string;
    readonly featureBranch: string;
    /** The latest run of each full check, which all passed. */
    readonly latest: readonly CheckRun[];
    readonly config: Config;
    readonly git: Git;
    readonly state: StoryRunState;
    readonly clock: Clock;
    readonly onEvent: (event: DrainEvent) => void;
  },
): Promise<FixLoopOutcome> {
  const loop = {
    work: { story },
    fullChecks: config.checks.full,
    settings: config.steps.fixer,
    state,
    clock,
    onEvent,
  };
  // The story's whole changes bound the polisher's work, and triage's design
  // rule, in every round. Lenses can't change the story, so in round 1 they
  // are the changes the lenses review.
  let storyChanges = await git.changes(storyBranch, featureBranch);
  let lensChanges = storyChanges;
  let lenses = lensesThatApply(config.lenses, {
    changedFiles: pathsOf(storyChanges),
    uiFiles: config.uiFiles,
  });
  let latest = passed;
  // What the previous round sent to the polisher, and its answers.
  let previous: {
    readonly routed: readonly Finding[];
    readonly dispositions: readonly Disposition[];
  } = { routed: [], dispositions: [] };
  // Every finding the lenses returned in earlier rounds, by which each
  // lens's ids carry on.
  const reported: Finding[] = [];
  for (let round = 1; ;) {
    const review = await reviewRound(sandbox, {
      work: { story },
      round,
      lenses,
      changes: lensChanges,
      storyFiles: pathsOf(storyChanges),
      earlierOf: (lens) =>
        earlierFindings(lens, previous.routed, previous.dispositions),
      numberFrom: (lens) =>
        1 + reported.filter((finding) => finding.lens === lens).length,
      latest,
      config,
      state,
      clock,
      onEvent,
    });
    switch (review.kind) {
      case "reviewed":
        return { kind: "green", latest };
      case "needs-human":
        return review;
      case "polish":
        break;
      default:
        throw new Error(
          `A review round's end of an unknown kind: ${JSON.stringify(review satisfies never)}`,
        );
    }
    reported.push(...review.reported);
    const polished = await polish(sandbox, {
      work: { story },
      findings: review.findings,
      round,
      changes: storyChanges,
      config,
      state,
      clock,
      onEvent,
    });
    if (polished.kind === "needs-human") return polished;
    const refixed = await fixLoop(sandbox, loop);
    if (refixed.kind === "needs-human") return refixed;
    const next = reReview({
      lenses: config.lenses,
      previous: { round, routed: review.findings },
    });
    // The fix loop after the polish ran the full checks last.
    if (next.kind === "reviewed") {
      return { kind: "green", latest: refixed.latest };
    }
    // The host's commit ids differ from the sandbox's, so the changes are
    // the host's since the round's tip, and the lenses are told the
    // sandbox's commit that the round reviewed as their base.
    const since = await git.changesSince(storyBranch, review.head);
    if (since.files.length === 0) {
      return { kind: "green", latest: refixed.latest };
    }
    storyChanges = await git.changes(storyBranch, featureBranch);
    lensChanges = { ...since, base: review.sandboxHead };
    lenses = next;
    latest = refixed.latest;
    previous = { routed: review.findings, dispositions: polished.dispositions };
    round = next.round;
  }
}
