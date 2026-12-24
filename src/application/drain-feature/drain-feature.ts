import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { drainOrder } from "../../domain/drains/drain-order/drain-order.ts";
import type { OrderProblem } from "../../domain/drains/drain-order/types/order-problem.ts";
import { drainSummaryOf } from "../../domain/accounting/drain-summary/drain-summary-of.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { Clock } from "../contracts/clock/clock.ts";
import type { ConfigSource } from "../contracts/config-source/config-source.ts";
import type { DrainSummaryWriter } from "../contracts/drain-summary-writer/drain-summary-writer.ts";
import type { Git } from "../contracts/git/git.ts";
import type { Ledger } from "../contracts/ledger/ledger.ts";
import type { StoryRunRepository } from "../contracts/story-run-repository/story-run-repository.ts";
import type { Tracker } from "../contracts/tracker/tracker.ts";
import type { Problem } from "../types/problem.ts";
import type { DrainFeatureEvent } from "./types/drain-feature-event.ts";
import type { DrainFeatureResult } from "./types/drain-feature-result.ts";
import { runStories } from "./utils/run-stories.ts";
import { ledgerSubscriber } from "../ledger-subscriber/ledger-subscriber.ts";

/**
 * Drains a feature (GLOSSARY.md): checks the config and the feature, cuts the
 * feature branch from main or merges main into it, and gives each ready
 * story, in drain order, a story run that lands its work on the feature
 * branch. Each agent call runs with its step's settings from the config, and
 * one that reaches the subscription limit waits on the clock until the limit
 * resets, then resumes its session (ADR 0004). The tracker shows each story
 * in progress, then how its run ended. A ready story is skipped while a
 * story it depends on isn't drained, or once its status isn't ready.
 * Without an agent runner it stops before git, since drain has no sandbox.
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
    clock,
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
    readonly clock: Clock;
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
      clock,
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
