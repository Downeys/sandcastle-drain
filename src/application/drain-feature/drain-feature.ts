import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { SkipReason } from "../../domain/drains/drain-event/types/skip-reason.ts";
import { drainNote } from "../../domain/drains/drain-note/drain-note.ts";
import { drainOrder } from "../../domain/drains/drain-order/drain-order.ts";
import type { OrderProblem } from "../../domain/drains/drain-order/types/order-problem.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import { drainSummaryOf } from "../../domain/accounting/drain-summary/drain-summary-of.ts";
import type { ConsideredStory } from "../../domain/accounting/drain-summary/types/considered-story.ts";
import type { Feature } from "../../domain/work/feature/feature.ts";
import type { StoryStatus } from "../../domain/work/story/types/story-status.ts";
import { waitingOn } from "../../domain/work/story/waiting-on.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { ConfigSource } from "../contracts/config-source/config-source.ts";
import type { DrainSummaryWriter } from "../contracts/drain-summary-writer/drain-summary-writer.ts";
import type { Git } from "../contracts/git/git.ts";
import type { Ledger } from "../contracts/ledger/ledger.ts";
import type { StoryRunRepository } from "../contracts/story-run-repository/story-run-repository.ts";
import type { Tracker } from "../contracts/tracker/tracker.ts";
import type { StatusWrite } from "../contracts/tracker/types/status-write.ts";
import type { Problem } from "../types/problem.ts";
import type { DrainFeatureEvent } from "./types/drain-feature-event.ts";
import type { DrainFeatureResult } from "./types/drain-feature-result.ts";
import { runStory } from "../run-story/run-story.ts";
import { savedAsItGoes } from "../story-run-state/saved-as-it-goes.ts";
import { featureReview } from "../feature-review/feature-review.ts";
import { ledgerSubscriber } from "../ledger-subscriber/ledger-subscriber.ts";

/**
 * Drains a feature (GLOSSARY.md): checks the config and the feature, cuts the
 * feature branch from main or merges main into it, and gives each ready
 * story, in drain order, a story run that lands its work on the feature
 * branch. Each agent call runs with its step's settings from the config. The
 * tracker shows each story in progress, then how its run ended. A ready story
 * is skipped while a story it depends on isn't drained, or once its status
 * isn't ready. Without an agent runner it stops before git, since drain has
 * no sandbox.
 *
 * Once a story has drained in this drain, the feature review (ADR 0004)
 * reviews the whole feature after the last story, and the result keeps what
 * it came to.
 *
 * Each story run's state is saved as it starts, after each step and as it
 * ends (ADR 0004), so the next drain can resume it. A save that fails stops
 * the drain, and the story stays in progress.
 *
 * It hands each event to `onEvent` as it happens, and doesn't wait on it.
 * Each agent call gets a line in the ledger, through a subscriber the drain
 * doesn't wait on either (ADR 0008), until it ends: before it returns or
 * throws, it waits for the ledger's writes still running.
 *
 * Once those writes have ended, a drain that ran to its end writes its drain
 * summary (GLOSSARY.md, ADR 0008), from its story runs, its ledger lines and
 * its feature review, and the result says where it is. A summary that can't
 * be written stops the drain. A drain that stops partway, or ends before any
 * story, writes none.
 */
export async function drainFeature(
  slug: string,
  {
    config,
    tracker,
    git,
    agentRunner,
    drain,
    ledger,
    storyRuns,
    summaries,
  }: {
    readonly config: ConfigSource;
    readonly tracker: Tracker;
    readonly git: Git;
    readonly agentRunner: AgentRunner | undefined;
    /** The drain's id, the UTC time it started, such as `2026-12-14T103205Z`. */
    readonly drain: string;
    readonly ledger: Ledger;
    readonly storyRuns: StoryRunRepository;
    readonly summaries: DrainSummaryWriter;
  },
  onEvent: (event: DrainFeatureEvent) => void,
): Promise<DrainFeatureResult> {
  // The config's problems come first, then the feature's, all at once.
  const configRead = await config.read();
  const read = await tracker.readFeature(slug);
  // Every story counts for the order, since a ready story can depend on one
  // that has drained.
  const order =
    read.kind === "read" ? drainOrder(read.feature.stories) : undefined;
  if (
    configRead.kind === "unreadable" ||
    read.kind === "unreadable" ||
    order?.kind !== "ordered"
  ) {
    return {
      kind: "invalid",
      problems: [
        ...(configRead.kind === "unreadable" ? configRead.problems : []),
        ...(read.kind === "unreadable" ? read.problems : []),
        ...(order?.kind === "unorderable" ? order.problems.map(described) : []),
      ],
    };
  }
  const { feature } = read;

  const ready = order.stories.filter((story) => story.status === "ready");
  const heading = { slug: feature.slug, title: feature.title };
  if (ready.length === 0) return { kind: "nothing-ready", feature: heading };
  if (agentRunner === undefined) {
    return {
      kind: "no-sandbox",
      feature: heading,
      stories: ready.map(({ id, title }) => ({ id, title })),
    };
  }

  const featureBranch = `feature/${slug}`;
  const cut = await git.createBranch(featureBranch, "main");
  if (cut.kind === "missing-base") {
    return {
      kind: "invalid",
      problems: [
        {
          source: "main",
          reason: `there's no such branch to cut ${featureBranch} from`,
        },
      ],
    };
  }
  let brought: Partial<Extract<DrainEvent, { kind: "drain-started" }>> =
    cut.kind === "created" ? { featureBranchCutFrom: "main" } : {};
  if (cut.kind === "exists") {
    const merge = await git.mergeBranch("main", featureBranch);
    switch (merge.kind) {
      case "up-to-date":
        break;
      case "fast-forwarded":
        brought = { featureBranchMerged: { from: "main", by: "fast-forward" } };
        break;
      case "merged":
        brought = { featureBranchMerged: { from: "main", by: "merge-commit" } };
        break;
      case "conflict":
        return {
          kind: "conflict",
          feature: heading,
          featureBranch,
          base: "main",
          files: merge.files,
        };
      case "missing-base":
        return {
          kind: "invalid",
          problems: [
            {
              source: "main",
              reason: `there's no such branch to merge into ${featureBranch}`,
            },
          ],
        };
      case "checked-out":
        return {
          kind: "invalid",
          problems: [
            {
              source: featureBranch,
              reason: `is checked out in ${merge.worktree}. drain moves the feature branch, so check out another branch there first`,
            },
          ],
        };
      default:
        throw new Error(
          `A branch merge of an unknown kind: ${JSON.stringify(merge satisfies never)}`,
        );
    }
  }

  const subscriber = ledgerSubscriber(
    ledger,
    // The experiment label arrives with `run --label` in stage 4.
    { drain, feature: slug, label: "" },
    onEvent,
  );
  const emit = (event: DrainFeatureEvent): void => {
    onEvent(event);
    subscriber.hear(event);
  };
  let ran: Awaited<ReturnType<typeof runStories>>;
  try {
    ran = await runStories(feature, ready, {
      featureBranch,
      brought,
      config: configRead.config,
      tracker,
      git,
      agentRunner,
      storyRuns,
      onEvent: emit,
    });
  } finally {
    // Also when a story run throws, so every line comes before the drain's
    // last word, and the summary comes after the ledger is whole.
    await subscriber.settled();
  }
  const { path } = await summaries.write(
    drainSummaryOf({
      drain,
      feature: heading,
      featureBranch,
      considered: ran.considered,
      featureReview: ran.result.featureReview,
      ledger: subscriber.lines(),
    }),
  );
  return { ...ran.result, drainSummary: path };
}

/**
 * Gives each ready story, in drain order, a story run, or skips it. Then,
 * once a story has drained in this drain, reviews the whole feature. Gives
 * back what the drain came to, and each story it considered, in drain order,
 * for the drain summary.
 */
async function runStories(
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
    const storyHeading = { id: story.id, title: story.title };
    const skip = (reason: SkipReason): void => {
      onEvent({ kind: "story-skipped", story: storyHeading, reason });
      skipped.push({ story: storyHeading, reason });
      considered.push({ kind: "skipped", story: storyHeading, reason });
    };

    const waiting = waitingOn(story, storiesNow());
    if (waiting.length > 0) {
      skip({
        kind: "waiting",
        on: waiting.map(({ id, title, status }) => ({
          story: { id, title },
          status,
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

/** An order problem, as the stories it names and what's wrong with them. */
function described(problem: OrderProblem): Problem {
  switch (problem.kind) {
    case "duplicate-id":
      return {
        source: sources(problem.stories),
        reason: `share the id ${JSON.stringify(problem.stories[0]?.id)}`,
      };
    case "duplicate-number":
      return {
        source: sources(problem.stories),
        reason: `share the number ${String(problem.stories[0]?.number)}`,
      };
    case "unknown-dependency":
      return {
        source: problem.story.source,
        reason: `depends on ${JSON.stringify(problem.dependency)}, which is no story in this feature`,
      };
    case "cycle": {
      const [first, ...rest] = problem.stories;
      if (first === undefined || rest.length === 0) {
        return {
          source: sources(problem.stories),
          reason: "depends on itself",
        };
      }
      const ids = [...problem.stories, first].map((story) => story.id);
      return {
        source: sources(problem.stories),
        reason: `depend on each other in a cycle: ${ids.join(" → ")}`,
      };
    }
    default:
      throw new Error(
        `An order problem of an unknown kind: ${JSON.stringify(problem satisfies never)}`,
      );
  }
}

function sources(stories: readonly Story[]): string {
  return stories.map((story) => story.source).join(", ");
}
