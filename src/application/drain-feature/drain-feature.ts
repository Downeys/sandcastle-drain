import { afterImplementer } from "../../domain/agents/implementer-result/after-implementer.ts";
import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { SkipReason } from "../../domain/drains/drain-event/types/skip-reason.ts";
import { drainNote } from "../../domain/drains/drain-note/drain-note.ts";
import { drainOrder } from "../../domain/drains/drain-order/drain-order.ts";
import type { OrderProblem } from "../../domain/drains/drain-order/types/order-problem.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import { drainSummaryOf } from "../../domain/accounting/drain-summary/drain-summary-of.ts";
import type { ConsideredStory } from "../../domain/accounting/drain-summary/types/considered-story.ts";
import type { Feature } from "../../domain/work/feature/feature.ts";
import { squashCommitFor } from "../../domain/delivery/squash-commit/squash-commit-for.ts";
import type { StoryRun } from "../../domain/drains/story-run/story-run.ts";
import type { StoryRunOutcome } from "../../domain/drains/story-run-outcome/story-run-outcome.ts";
import type { StoryStatus } from "../../domain/work/story/types/story-status.ts";
import { waitingOn } from "../../domain/work/story/waiting-on.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { Config } from "../../domain/work/config/config.ts";
import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import { earlierFindings } from "../../domain/review/re-review/earlier-findings.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import { lensesThatApply } from "../../domain/agents/lens/lenses-that-apply.ts";
import { reReview } from "../../domain/review/re-review/re-review.ts";
import type { AgentRunner } from "../contracts/agent-runner/agent-runner.ts";
import type { ImplementerInput } from "../contracts/agent-runner/types/implementer-input.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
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
import { RESULT_RETRIES } from "../with-result-retries/constants/result-retries.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { featureReview } from "../feature-review/feature-review.ts";
import { fixLoop } from "../fix-loop/fix-loop.ts";
import { keepEarlierAttempt } from "../keep-earlier-attempt/keep-earlier-attempt.ts";
import { ledgerSubscriber } from "../ledger-subscriber/ledger-subscriber.ts";
import { pathsOf } from "../../domain/review/changes/paths-of.ts";
import { polish } from "../polish/polish.ts";
import { reviewRound } from "../review-round/review-round.ts";
import { setupFailure } from "../../domain/checks/setup-run/setup-failure.ts";
import { withResultRetries } from "../with-result-retries/with-result-retries.ts";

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

/**
 * One story run (GLOSSARY.md), on its own story branch and sandbox. Gives
 * back how it ended, and once its work has landed, the latest run of each of
 * its full checks.
 */
async function runStory(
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
  const heading = { id: story.id, title: story.title };
  const cut = await git.createBranch(storyBranch, featureBranch);
  switch (cut.kind) {
    case "created":
      break;
    case "exists": {
      // A story set back to ready starts fresh (ADR 0006).
      const kept = await keepEarlierAttempt(storyBranch, git);
      if (kept.kind === "checked-out") {
        return {
          outcome: needsHuman(
            `its earlier story branch, ${storyBranch}, is checked out in ${kept.worktree}`,
          ),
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
      outcome: needsHuman(`its sandbox didn't open: ${opening.reason}`),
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
          outcome: needsHuman(setupFailure(run.outcome.exitCode, run.output)),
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
      const after = await fixReviewAndPolish(sandbox, {
        story,
        storyBranch,
        featureBranch,
        config,
        git,
        state,
        onEvent,
      });
      if (after.kind === "needs-human") {
        outcome = needsHuman(after.reason);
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
    squashCommitFor(story, outcome),
  );
  switch (squash.kind) {
    case "squashed":
      return { outcome, ...(latest === undefined ? {} : { latest }) };
    case "diverged":
      return {
        outcome: needsHuman(
          `its work didn't land: ${featureBranch} moved while it ran`,
        ),
      };
    case "checked-out":
      return {
        outcome: needsHuman(
          `its work didn't land: ${featureBranch} is checked out in ${squash.worktree}`,
        ),
      };
    default:
      throw new Error(
        `A branch squash of an unknown kind: ${JSON.stringify(squash satisfies never)}`,
      );
  }
}

/**
 * A story's steps after an implementer that's done (ADR 0004): the fix loop,
 * then a review round, and when the round sends findings to the polisher,
 * the polish and a fresh fix loop, with its own fixer runs and session. Then
 * up to two re-reviews, each of what changed since the previous round, each
 * followed in turn by its polish and fix loop. The review ends with a round
 * that sends the polisher nothing, after the last re-review's fix loop, or
 * when nothing changed since the previous round.
 *
 * Gives back `green` once the full checks pass after the last step, with
 * their latest runs, or why the story needs a human.
 */
async function fixReviewAndPolish(
  sandbox: StorySandbox,
  {
    story,
    storyBranch,
    featureBranch,
    config,
    git,
    state,
    onEvent,
  }: {
    readonly story: Story;
    readonly storyBranch: string;
    readonly featureBranch: string;
    readonly config: Config;
    readonly git: Git;
    readonly state: StoryRunState;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<
  | { readonly kind: "green"; readonly latest: readonly CheckRun[] }
  | { readonly kind: "needs-human"; readonly reason: string }
> {
  const loop = {
    work: { story },
    fullChecks: config.checks.full,
    settings: config.steps.fixer,
    state,
    onEvent,
  };
  const fixed = await fixLoop(sandbox, loop);
  if (fixed.kind === "needs-human") return fixed;
  // The story's whole changes bound the polisher's work, and triage's design
  // rule, in every round. Lenses can't change the story, so in round 1 they
  // are the changes the lenses review.
  let storyChanges = await git.changes(storyBranch, featureBranch);
  let lensChanges = storyChanges;
  let lenses = lensesThatApply(config.lenses, {
    changedFiles: pathsOf(storyChanges),
    uiFiles: config.uiFiles,
  });
  let latest = fixed.latest;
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

/** The state of a story run that has started, saved at each change. */
function savedAsItGoes(
  storyRuns: StoryRunRepository,
  started: StoryRun,
): StoryRunState {
  let storyRun = started;
  const save = async (next: StoryRun): Promise<void> => {
    await storyRuns.save(next);
    storyRun = next;
  };
  return {
    completed: (step) =>
      save({ ...storyRun, steps: [...storyRun.steps, step] }),
    ended: (outcome) => save({ ...storyRun, outcome }),
    steps: () => storyRun.steps,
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

function needsHuman(reason: string): StoryRunOutcome {
  return { kind: "needs-human", reason };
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
