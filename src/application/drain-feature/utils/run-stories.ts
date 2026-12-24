import { storyHeadingOf } from "../../../domain/work/story/story-heading-of.ts";
import type { ConsideredStory } from "../../../domain/accounting/drain-summary/types/considered-story.ts";
import type { CheckRun } from "../../../domain/checks/check-run/check-run.ts";
import type { DrainEvent } from "../../../domain/drains/drain-event/drain-event.ts";
import type { SkipReason } from "../../../domain/drains/drain-event/types/skip-reason.ts";
import { drainNote } from "../../../domain/drains/drain-note/drain-note.ts";
import type { Config } from "../../../domain/work/config/config.ts";
import type { Feature } from "../../../domain/work/feature/feature.ts";
import type { Story } from "../../../domain/work/story/story.ts";
import type { StoryHeading } from "../../../domain/work/story/types/story-heading.ts";
import type { StoryStatus } from "../../../domain/work/story/types/story-status.ts";
import { waitingOn } from "../../../domain/work/story/waiting-on.ts";
import type { AgentRunner } from "../../contracts/agent-runner/agent-runner.ts";
import type { Clock } from "../../contracts/clock/clock.ts";
import type { Git } from "../../contracts/git/git.ts";
import type { StoryRunRepository } from "../../contracts/story-run-repository/story-run-repository.ts";
import type { Tracker } from "../../contracts/tracker/tracker.ts";
import type { StatusWrite } from "../../contracts/tracker/types/status-write.ts";
import { featureReview } from "../../feature-review/feature-review.ts";
import { runStory } from "../../run-story/run-story.ts";
import { savedAsItGoes } from "../../story-run-state/saved-as-it-goes.ts";
import type { DrainFeatureEvent } from "../types/drain-feature-event.ts";
import type { DrainFeatureResult } from "../types/drain-feature-result.ts";

/**
 * Gives each ready story, in drain order, a story run, or skips it. Then,
 * once a story has drained in this drain, reviews the whole feature. Gives
 * back what the drain came to, and each story it considered, in drain order,
 * for the drain summary.
 */
export async function runStories(
  feature: Feature,
  ready: readonly Story[],
  {
    featureBranch,
    brought,
    config,
    tracker,
    git,
    agentRunner,
    storyRuns,
    clock,
    onEvent,
  }: {
    readonly featureBranch: string;
    /** How the drain brought the feature branch up to date. */
    readonly brought: Partial<Extract<DrainEvent, { kind: "drain-started" }>>;
    readonly config: Config;
    readonly tracker: Tracker;
    readonly git: Git;
    readonly agentRunner: AgentRunner;
    readonly storyRuns: StoryRunRepository;
    /** What agent calls wait on, when they reach the subscription limit. */
    readonly clock: Clock;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<{
  readonly result: Omit<
    Extract<DrainFeatureResult, { kind: "finished" }>,
    "drainSummary"
  >;
  readonly considered: readonly ConsideredStory[];
}> {
  const { slug } = feature;
  const heading = { slug, title: feature.title };
  onEvent({
    kind: "drain-started",
    feature: heading,
    featureBranch,
    ...brought,
    stories: ready.map(({ id, title }) => ({ id, title })),
  });

  const titles = new Map(feature.stories.map(({ id, title }) => [id, title]));
  const runs = [];
  const skipped: { story: StoryHeading; reason: SkipReason }[] = [];
  const considered: ConsideredStory[] = [];
  // Each story's status as this drain moves it, so a story waits on what
  // became of the stories before it.
  const current = new Map<string, StoryStatus>(
    feature.stories.map(({ id, status }) => [id, status]),
  );
  // The latest full check runs of the last story this drain drained. They
  // ran on the tree the feature branch holds, since nothing else moves the
  // feature branch during a drain: a move ends a squash as diverged.
  let lastDrained: readonly CheckRun[] | undefined;
  const storiesNow = () =>
    feature.stories.map((s) => ({
      ...s,
      status: current.get(s.id) ?? s.status,
    }));
  for (const story of ready) {
    const storyBranch = `story/${slug}/${story.id}`;
    const storyHeading = storyHeadingOf(story);
    const skip = (reason: SkipReason): void => {
      onEvent({ kind: "story-skipped", story: storyHeading, reason });
      skipped.push({ story: storyHeading, reason });
      considered.push({ kind: "skipped", story: storyHeading, reason });
    };

    const waiting = waitingOn(story, storiesNow());
    if (waiting.length > 0) {
      skip({
        kind: "waiting",
        on: waiting.map((each) => ({
          story: storyHeadingOf(each),
          status: each.status,
        })),
      });
      continue;
    }

    const started = await tracker.updateStatus(story, {
      from: "ready",
      to: "in-progress",
    });
    switch (started.kind) {
      case "written":
        current.set(story.id, "in-progress");
        break;
      case "changed":
        current.set(story.id, started.status);
        skip({ kind: "status-changed", status: started.status });
        continue;
      case "unwritable":
        skip({ kind: "status-unwritable", reason: started.reason });
        continue;
      default:
        throw new Error(
          `A status write of an unknown kind: ${JSON.stringify(started satisfies never)}`,
        );
    }

    onEvent({ kind: "story-run-started", story: storyHeading, storyBranch });
    const state = savedAsItGoes(
      storyRuns,
      await storyRuns.start({ feature: slug, story: story.id, storyBranch }),
    );
    // The feature branch holds every story drained so far, in this drain or
    // an earlier one. A story that has since left the tracker keeps its id.
    const landed = await git.landedStories(featureBranch, "main");
    const { outcome, latest } = await runStory(story, storyBranch, {
      feature,
      featureBranch,
      drainedStories: landed.map(({ story: id, summary }) => ({
        title: titles.get(id) ?? id,
        summary,
      })),
      config,
      git,
      agentRunner,
      state,
      clock,
      onEvent,
    });
    await state.ended(outcome);
    current.set(story.id, outcome.kind);
    // A story run that throws stops the drain, and its story stays in
    // progress.
    const ended = await tracker.updateStatus(story, {
      from: "in-progress",
      to: outcome.kind,
      note: drainNote(outcome, { storyBranch, featureBranch }),
    });
    if (ended.kind !== "written") {
      onEvent({
        kind: "status-not-written",
        story: storyHeading,
        status: outcome.kind,
        reason: notWritten(ended),
      });
    }
    onEvent({
      kind: "story-run-ended",
      story: storyHeading,
      storyBranch,
      outcome,
    });
    runs.push({ story: storyHeading, storyBranch, outcome });
    considered.push({
      kind: "ran",
      story: storyHeading,
      storyBranch,
      outcome,
      steps: state.steps(),
    });
    if (latest !== undefined) lastDrained = latest;
  }
  const reviewed =
    lastDrained === undefined
      ? undefined
      : await featureReview(feature, {
          featureBranch,
          latest: lastDrained,
          config,
          git,
          agentRunner,
          clock,
          onEvent,
        });
  return {
    result: {
      kind: "finished",
      feature: heading,
      featureBranch,
      storyRuns: runs,
      skipped,
      ...(reviewed === undefined ? {} : { featureReview: reviewed }),
    },
    considered,
  };
}

/** Why the tracker didn't write a status, after the status drain meant. */
function notWritten(write: Exclude<StatusWrite, { kind: "written" }>): string {
  switch (write.kind) {
    case "changed":
      return `it changed to ${write.status} during the drain`;
    case "unwritable":
      return write.reason;
    default:
      throw new Error(
        `A status write of an unknown kind: ${JSON.stringify(write satisfies never)}`,
      );
  }
}
