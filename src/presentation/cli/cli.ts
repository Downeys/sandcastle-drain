import { Command, CommanderError } from "commander";
import type { DrainFeatureEvent } from "../../application/drain-feature/types/drain-feature-event.ts";
import type { DrainFeatureResult } from "../../application/drain-feature/types/drain-feature-result.ts";
import type { Problem } from "../../application/types/problem.ts";
import type { CliContext } from "./types/cli-context.ts";

type SkipReason = Extract<
  DrainFeatureEvent,
  { kind: "story-skipped" }
>["reason"];
type StoryStatus = Extract<
  DrainFeatureEvent,
  { kind: "status-not-written" }
>["status"];
type AgentStep = Extract<DrainFeatureEvent, { kind: "step-started" }>["step"];
type StepEnded = Extract<DrainFeatureEvent, { kind: "step-ended" }>;
type Lens = Extract<
  DrainFeatureEvent,
  { kind: "review-round-started" }
>["lenses"][number];
type NotApplicableLens = Extract<
  DrainFeatureEvent,
  { kind: "review-round-started" }
>["notApplicable"][number];

/** Runs drain's command line and returns its exit code. */
export async function runCli(
  argv: readonly string[],
  context: CliContext,
): Promise<number> {
  const { stdout, stderr } = context;
  let exitCode = 0;

  const program = new Command("drain")
    .description(
      "Turns a feature's stories into reviewed, tested commits on a feature branch.",
    )
    // Commander throws where it would exit, so drain sets its own exit code.
    // Its subcommands take these settings too.
    .exitOverride()
    .configureOutput({
      writeOut: (text) => stdout.write(text),
      writeErr: (text) => stderr.write(text),
    })
    .showHelpAfterError();

  program
    .command("run")
    .description(
      "Drain a feature's ready stories, each on its own story branch in a sandbox of its own.",
    )
    .argument("<feature>", "the feature's folder in docs/features/")
    .action(async (feature: string) => {
      let result: DrainFeatureResult;
      try {
        result = await context.drainFeature(feature, (event) => {
          stdout.write(eventText(event));
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        stderr.write(`drain stopped: ${message}\n`);
        exitCode = 1;
        return;
      }
      switch (result.kind) {
        case "nothing-ready":
          stdout.write(`${result.feature.title}: no ready stories\n`);
          return;
        case "no-sandbox":
          stderr.write(
            `drain can't run ${feature} yet: drain's sandbox arrives in stage 3.\n`,
          );
          exitCode = 1;
          return;
        case "finished":
          // A drain that ran exits 0, whatever became of its stories. Its
          // last lines name the feature branch and the drain summary.
          stdout.write(finishedText(result));
          stdout.write(lines([`Drain summary: ${result.drainSummary}`]));
          return;
        case "conflict":
          stderr.write(conflictText(feature, result));
          exitCode = 1;
          return;
        case "invalid":
          stderr.write(problemsText(feature, result.problems));
          exitCode = 1;
          return;
        default:
          throw new Error(
            `A drain result of an unknown kind: ${JSON.stringify(result satisfies never)}`,
          );
      }
    });

  try {
    await program.parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode;
    throw error;
  }
  return exitCode;
}

/**
 * An event as lines of progress, each about one story starting with its id,
 * or about the feature review starting with `feature review`.
 */
function eventText(event: DrainFeatureEvent): string {
  switch (event.kind) {
    case "drain-started": {
      const { feature, featureBranch, stories } = event;
      const count =
        stories.length === 1
          ? "1 ready story"
          : `${stories.length} ready stories`;
      const width = Math.max(...stories.map((story) => story.id.length));
      return lines([
        `${feature.title}: ${count}, in drain order, on ${featureBranch}${broughtText(event)}`,
        ...stories.map(
          (story) => `  ${story.id.padEnd(width)}  ${story.title}`,
        ),
      ]);
    }
    case "story-skipped":
      return lines([
        `${whose(event.story)}: skipped: ${skipText(event.reason)}`,
      ]);
    case "story-run-started":
      return lines([`${whose(event.story)}: started on ${event.storyBranch}`]);
    case "earlier-attempt-kept":
      return lines([
        `${whose(event.story)}: kept its earlier story branch as ${event.keptAs}`,
      ]);
    case "setup-ended": {
      const { outcome, durationMs } = event.run;
      return lines([
        `${whose(event.story)}: setup ${runText(outcome)}, ${durationText(durationMs)}`,
      ]);
    }
    case "check-run-ended": {
      const { tier, check, outcome, durationMs } = event.run;
      return lines([
        `${whose(event.story)}: ${tier} check ${check.name} ${runText(outcome)}, ${durationText(durationMs)}`,
      ]);
    }
    case "step-started": {
      const { model, effort } = event.settings;
      const run =
        event.run === undefined
          ? ""
          : `, run ${event.run.number} of ${event.run.of}`;
      return lines([
        `${whose(event.story)}: ${stepText(event.step)} started (${model}, effort ${effort})${run}`,
      ]);
    }
    case "result-retry-started":
      return lines([
        `${whose(event.story)}: ${stepText(event.step)} returned no valid result, retry ${event.retry} of ${event.retries}`,
      ]);
    case "limit-wait-started":
      return lines([
        `${whose(event.story)}: ${stepText(event.step)} hit the subscription limit (${event.limit.window} window), waiting until ${minuteText(event.until)} (${durationText(event.waitMs)})`,
      ]);
    case "limit-retry-started":
      return lines([
        `${whose(event.story)}: the subscription limit has reset, so the ${stepText(event.step)} resumes its session`,
      ]);
    case "agent-call-ended":
      return lines([
        `${whose(event.story)}: ${stepText(event.step)}'s agent call: ${tookText(event.call)}`,
      ]);
    case "ledger-not-written": {
      const { about } = event;
      const line =
        about.kind === "agent-call"
          ? `an agent call of the ${stepText(about.step)}`
          : `a run of the check ${about.check}`;
      return lines([
        `${whose(event.story)}: ${line} isn't in the ledger: ${oneLine(event.reason)}`,
      ]);
    }
    case "step-ended":
      return lines([
        `${whose(event.story)}: ${stepText(event.step)} ${stepEndText(event)}`,
      ]);
    case "review-round-started":
      return lines([
        `${whose(event.story)}: review round ${event.round}: ${listText(event.lenses)}${notApplicableText(event.notApplicable)}`,
      ]);
    case "review-round-ended": {
      const { polisher, deferred, dropped } = event.triage;
      const { length: reopened } = event.reopened;
      const reopenedText = reopened === 0 ? "" : `, ${reopened} reopened`;
      return lines([
        `${whose(event.story)}: review round ${event.round}: ${findingsText(polisher.length)} for the polisher${reopenedText}, ${deferred.length} deferred, ${dropped.length} dropped`,
      ]);
    }
    case "status-not-written":
      return lines([
        `${whose(event.story)}: its status wasn't set to ${event.status}: ${oneLine(event.reason)}`,
      ]);
    case "story-run-ended": {
      const { story, storyBranch, outcome } = event;
      return lines([
        outcome.kind === "drained"
          ? `${story.id}: drained`
          : `${story.id}: needs a human: ${oneLine(outcome.reason)} (see ${storyBranch})`,
      ]);
    }
    case "feature-review-started": {
      const kept =
        event.keptAs === undefined
          ? ""
          : ` (kept its earlier branch as ${event.keptAs})`;
      return lines([
        `${whose(null)}: started on ${event.featureReviewBranch}${kept}`,
      ]);
    }
    case "feature-review-ended":
      return lines([`${whose(null)}: ${featureReviewEndText(event)}`]);
    default:
      throw new Error(
        `A drain event of an unknown kind: ${JSON.stringify(event satisfies never)}`,
      );
  }
}

/**
 * Whose an event is, at the start of its line: its story's id, or `feature
 * review` for the feature review's.
 */
function whose(story: { readonly id: string } | null): string {
  return story?.id ?? "feature review";
}

/** What the feature review came to, after `feature review: `. */
function featureReviewEndText({
  featureReviewBranch,
  featureBranch,
  outcome,
}: Extract<DrainFeatureEvent, { kind: "feature-review-ended" }>): string {
  switch (outcome.kind) {
    case "landed":
      return `landed on ${featureBranch}`;
    case "nothing-to-land":
      return "nothing to land";
    case "needs-human":
      return `needs a human: ${oneLine(outcome.reason)} (see ${featureReviewBranch})`;
    default:
      throw new Error(
        `A feature review's outcome of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}

/** Why a ready story didn't start, after `skipped: `. */
function skipText(reason: SkipReason): string {
  switch (reason.kind) {
    case "waiting": {
      const each = reason.on.map(
        ({ story, status }) => `${story.id}, which ${statusText(status)}`,
      );
      const last = each.pop() ?? "";
      return `it depends on ${each.length === 0 ? last : `${each.join(", ")}, and ${last}`}`;
    }
    case "status-changed":
      return `its status changed to ${reason.status} during the drain`;
    case "status-unwritable":
      return `its status can't be written: ${oneLine(reason.reason)}`;
    default:
      throw new Error(
        `A skip of an unknown kind: ${JSON.stringify(reason satisfies never)}`,
      );
  }
}

/** Where a story a skipped story depends on stands, after its id and `which`. */
function statusText(status: StoryStatus): string {
  switch (status) {
    case "needs-human":
      return "needs a human";
    case "draft":
      return "is a draft";
    case "in-progress":
      return "is in progress";
    case "ready":
      return "isn't drained";
    case "drained":
      return "is drained";
    default:
      throw new Error(
        `A story status of an unknown kind: ${JSON.stringify(status satisfies never)}`,
      );
  }
}

/** How the drain brought the feature branch up to date, if it had to. */
function broughtText({
  featureBranchCutFrom,
  featureBranchMerged,
}: Extract<DrainFeatureEvent, { kind: "drain-started" }>): string {
  if (featureBranchCutFrom !== undefined) {
    return `, cut from ${featureBranchCutFrom}`;
  }
  if (featureBranchMerged === undefined) return "";
  const { from, by } = featureBranchMerged;
  switch (by) {
    case "merge-commit":
      return `, with ${from} merged in`;
    case "fast-forward":
      return `, fast-forwarded to ${from}`;
    default:
      throw new Error(
        `A merge of an unknown kind: ${JSON.stringify(by satisfies never)}`,
      );
  }
}

/** A step by its name in a line, such as `implementer` or `security lens`. */
function stepText(step: AgentStep): string {
  switch (step) {
    case "implementer":
    case "fixer":
    case "polisher":
      return step;
    case "completeness":
    case "conventions":
    case "security":
    case "ui-ux":
      return `${step} lens`;
    default:
      throw new Error(
        `A step of an unknown kind: ${JSON.stringify(step satisfies never)}`,
      );
  }
}

/** How a step ended, after its name. */
function stepEndText(event: StepEnded): string {
  switch (event.step) {
    case "implementer":
      return callText(event.call);
    case "fixer":
      return fixerCallText(event.call);
    case "polisher":
      return polisherCallText(event.call);
    case "completeness":
    case "conventions":
    case "security":
    case "ui-ux":
      return lensCallText(event.call);
    default:
      throw new Error(
        `A step of an unknown kind: ${JSON.stringify(event satisfies never)}`,
      );
  }
}

/** How a step's last agent call ended. */
type StepCall = StepEnded["call"];

/** How the implementer's step ended, after its name. */
function callText(
  call: Extract<
    DrainFeatureEvent,
    { kind: "step-ended"; step: "implementer" }
  >["call"],
): string {
  if (call.kind !== "returned") return endText(call);
  const { outcome } = call.result;
  const commits = call.commits === 1 ? "1 commit" : `${call.commits} commits`;
  return outcome.kind === "done" || call.commits > 0
    ? `returned ${outcome.kind}, with ${commits}`
    : `returned ${outcome.kind}`;
}

/** How a fixer's agent call ended, after the step's name. */
function fixerCallText(
  call: Extract<
    DrainFeatureEvent,
    { kind: "step-ended"; step: "fixer" }
  >["call"],
): string {
  if (call.kind !== "returned") return endText(call);
  return `finished, with ${commitsText(call.commits)}`;
}

/** A step's commits, such as `no commit` or `3 commits`. */
function commitsText(commits: number): string {
  if (commits === 0) return "no commit";
  return commits === 1 ? "1 commit" : `${commits} commits`;
}

/** How the polisher's step ended, after its name. */
function polisherCallText(
  call: Extract<StepEnded, { step: "polisher" }>["call"],
): string {
  if (call.kind !== "returned") return endText(call);
  const { dispositions } = call.result;
  const fixed = dispositions.filter(({ outcome }) => outcome === "fixed");
  const declined = dispositions.length - fixed.length;
  const said =
    fixed.length === 0
      ? `declined ${findingsText(declined)}`
      : declined === 0
        ? `fixed ${findingsText(fixed.length)}`
        : `fixed ${findingsText(fixed.length)} and declined ${declined}`;
  return `${said}, with ${commitsText(call.commits)}`;
}

/** A count of findings, such as `1 finding` or `0 findings`. */
function findingsText(count: number): string {
  return count === 1 ? "1 finding" : `${count} findings`;
}

/** How a lens's step ended, after its name. */
function lensCallText(
  call: Extract<StepEnded, { step: Lens }>["call"],
): string {
  if (call.kind === "out-of-step") return "left its branch out of step";
  if (call.kind !== "returned") return endText(call);
  const { length } = call.result.findings;
  if (length === 0) return "returned no findings";
  return length === 1 ? "returned 1 finding" : `returned ${length} findings`;
}

/** Names as a list in a sentence, such as `a, b and c`. */
function listText(names: readonly string[]): string {
  const each = [...names];
  const last = each.pop() ?? "";
  return each.length === 0 ? last : `${each.join(", ")} and ${last}`;
}

/**
 * The lenses that don't review a story in a round, or the feature in the
 * feature review, and why, after the ones that do.
 */
function notApplicableText(lenses: readonly NotApplicableLens[]): string {
  if (lenses.length === 0) return "";
  const each = lenses.map(({ lens, because }) => {
    switch (because) {
      case "no-ui-globs":
        return `${lens} doesn't apply: ui isn't set`;
      case "no-ui-file-changed":
        return `${lens} doesn't apply: no changed file matches ui`;
      case "nothing-routed":
        return `${lens} doesn't re-run: none of its findings went to the polisher`;
      case "not-in-feature-review":
        return `${lens} isn't part of the feature review`;
      default:
        throw new Error(
          `A lens that doesn't apply for an unknown reason: ${JSON.stringify(because satisfies never)}`,
        );
    }
  });
  return ` (${each.join("; ")})`;
}

/** How an agent call that returned nothing drain can use ended, after the step's name. */
function endText(call: Exclude<StepCall, { kind: "returned" }>): string {
  switch (call.kind) {
    case "failed":
      return "failed";
    case "ended-early":
      return `ended early (${call.terminalReason})`;
    case "no-result":
      return "returned no valid result";
    case "rate-limited":
      return "hit the subscription limit";
    case "out-of-step":
      return "ended out of step with the host";
    default:
      throw new Error(
        `An agent call of an unknown kind: ${JSON.stringify(call satisfies never)}`,
      );
  }
}

/** How a setup or check run ended: `passed`, or `failed (exit 1)`. */
function runText(
  outcome: Extract<
    DrainFeatureEvent,
    { kind: "check-run-ended" }
  >["run"]["outcome"],
): string {
  return outcome.kind === "passed"
    ? "passed"
    : `failed (exit ${outcome.exitCode})`;
}

/** Tokens as every machine prints them, such as `18,683`. */
const TOKENS = new Intl.NumberFormat("en-US");

/** What an agent call took: its time, all its tokens and its cost. */
function tookText({
  durationMs,
  tokens,
  costUsd,
}: Extract<DrainFeatureEvent, { kind: "agent-call-ended" }>["call"]): string {
  const time = durationText(durationMs);
  if (tokens === undefined) return `${time}, tokens unknown`;
  const { input, output, cacheRead, cacheWrite } = tokens;
  const total = `${TOKENS.format(input + output + cacheRead + cacheWrite)} tokens`;
  return costUsd === undefined
    ? `${time}, ${total}`
    : `${time}, ${total}, ~$${costUsd.toFixed(2)}`;
}

/** A time to the minute, rounded down, in UTC, such as `2026-12-21 14:30 UTC`. */
function minuteText(time: string): string {
  const iso = new Date(time).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/**
 * A duration, rounded down: tenths of a second under a minute, such as
 * `4.2 s`, then `2 min 5 s`, then `1 h 2 min`.
 */
function durationText(ms: number): string {
  const seconds = Math.floor(ms / 1_000);
  if (seconds < 60) return `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** How many stories drained, needed a human or were skipped, and where their work is. */
function finishedText({
  feature,
  featureBranch,
  storyRuns,
  skipped,
}: Extract<DrainFeatureResult, { kind: "finished" }>): string {
  const drained = storyRuns.filter(
    ({ outcome }) => outcome.kind === "drained",
  ).length;
  const needHuman = storyRuns.length - drained;
  const counts = [`${drained} drained`];
  if (needHuman > 0) {
    counts.push(`${needHuman} ${needHuman === 1 ? "needs" : "need"} a human`);
  }
  if (skipped.length > 0) counts.push(`${skipped.length} skipped`);
  return lines([`${feature.title}: ${counts.join(", ")}, on ${featureBranch}`]);
}

function conflictText(
  feature: string,
  {
    featureBranch,
    base,
    files,
  }: Extract<DrainFeatureResult, { kind: "conflict" }>,
): string {
  return lines([
    `drain can't run ${feature}: merging ${base} into ${featureBranch} conflicts in:`,
    ...files.map((file) => `  ${file}`),
    `Merge ${base} into ${featureBranch} yourself, then run drain again.`,
  ]);
}

function problemsText(feature: string, problems: readonly Problem[]): string {
  return lines([
    `drain can't run ${feature}:`,
    ...problems.map(({ source, reason }) => `  ${source}: ${reason}`),
  ]);
}

/** Text that may run over several lines, such as zod's errors, on one. */
function oneLine(text: string): string {
  return text.replaceAll(/\s*\n\s*/g, " ");
}

function lines(texts: readonly string[]): string {
  return texts.map((text) => `${text}\n`).join("");
}
