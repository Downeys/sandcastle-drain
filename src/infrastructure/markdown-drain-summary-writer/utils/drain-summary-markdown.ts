import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { SkipReason } from "../../../domain/drains/drain-event/types/skip-reason.ts";
import type { DrainSummary } from "../../../domain/accounting/drain-summary/drain-summary.ts";
import type { StepTotals } from "../../../domain/accounting/drain-summary/types/step-totals.ts";
import type { SummarizedFeatureReview } from "../../../domain/accounting/drain-summary/types/summarized-feature-review.ts";
import type { SummarizedStory } from "../../../domain/accounting/drain-summary/types/summarized-story.ts";
import type { Totals } from "../../../domain/accounting/drain-summary/types/totals.ts";
import type { Finding } from "../../../domain/review/finding/finding.ts";
import type { StoryStatus } from "../../../domain/work/story/types/story-status.ts";
import { stepName } from "../../../domain/agents/agent-step/step-name.ts";
import { evidenceSourceText } from "../../utils/evidence-source-text.ts";

/**
 * A drain summary (GLOSSARY.md) as Markdown, for a person: what became of
 * each story and of the feature review, then the findings left for a
 * person, then the time and tokens of each story and step. Each line ends
 * in LF.
 */
export function drainSummaryMarkdown(summary: DrainSummary): string {
  const blocks: string[][] = [
    [`# ${text(summary.feature.title)}: drain ${text(summary.drain)}`],
    [`Feature branch: ${code(summary.featureBranch)}`],
    ["## Stories"],
    [
      row(["Story", "Title", "Outcome"]),
      row(["---", "---", "---"]),
      ...summary.stories.map((story) =>
        row([
          cellCode(story.story.id),
          text(story.story.title),
          outcomeCell(story),
        ]),
      ),
    ],
    [
      `Feature review: ${featureReviewText(summary.featureReview, summary.featureBranch)}`,
    ],
    ["## Left for a person"],
    ...leftBlocks(summary),
    ["## Time and tokens"],
    [
      "Times add up each agent call and check run. A story's lenses run in parallel, so its total is more than the time it took. Costs are estimates at list prices.",
    ],
    ...summary.stories.flatMap((story) =>
      story.kind === "ran"
        ? [
            [`### ${text(story.story.id)}: ${text(story.story.title)}`],
            ...timeBlocks(story),
          ]
        : [],
    ),
    ...(summary.featureReview.kind === "ran"
      ? [["### Feature review"], ...timeBlocks(summary.featureReview)]
      : []),
    ["### The whole drain"],
    [
      row(["Runs", "Time", "Tokens", "Cost"]),
      row(["---:", "---:", "---:", "---:"]),
      row(totalCells(summary.total)),
    ],
  ];
  return blocks
    .map((block) => block.map((line) => `${line}\n`).join(""))
    .join("\n");
}

/** What became of a story, in its row of the stories' table. */
function outcomeCell(story: SummarizedStory): string {
  if (story.kind === "skipped") return `skipped: ${skipText(story.reason)}`;
  const { outcome, storyBranch } = story;
  switch (outcome.kind) {
    case "drained":
      return "drained";
    case "needs-human":
      return `needs a human: ${text(outcome.reason)} (see ${cellCode(storyBranch)})`;
    default:
      throw new Error(
        `A story run outcome of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}

/**
 * Why a ready story didn't start, after `skipped: `. It mirrors the CLI's,
 * in `src/presentation/cli/cli.ts`, which Infrastructure can't import.
 */
function skipText(reason: SkipReason): string {
  switch (reason.kind) {
    case "waiting": {
      const each = reason.on.map(
        ({ story, status }) => `${text(story.id)}, which ${statusText(status)}`,
      );
      const last = each.pop() ?? "";
      return `it depends on ${each.length === 0 ? last : `${each.join(", ")}, and ${last}`}`;
    }
    case "status-changed":
      return `its status changed to ${reason.status} during the drain`;
    case "status-unwritable":
      return `its status can't be written: ${text(reason.reason)}`;
    default:
      throw new Error(
        `A skip of an unknown kind: ${JSON.stringify(reason satisfies never)}`,
      );
  }
}

/**
 * Where a story a skipped story depends on stands, after its id and `which`.
 * It mirrors the CLI's.
 */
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

/** What became of the feature review, after `Feature review: `. */
function featureReviewText(
  review: SummarizedFeatureReview,
  featureBranch: string,
): string {
  if (review.kind === "not-run") {
    return review.because === "nothing-drained"
      ? "didn't run, since no story drained."
      : "didn't run, since no lens in the config reviews a feature.";
  }
  const { outcome } = review;
  switch (outcome.kind) {
    case "landed":
      return `landed on ${code(featureBranch)}.`;
    case "nothing-to-land":
      return "nothing to land.";
    case "needs-human":
      return `needs a human: ${text(outcome.reason)} (see ${code(review.featureReviewBranch)}).`;
    default:
      throw new Error(
        `A feature review's outcome of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}

/**
 * The findings each story and the feature review left for a person, under a
 * heading for each that left any.
 */
function leftBlocks({ stories, featureReview }: DrainSummary): string[][] {
  const groups = [
    ...stories.flatMap((story) =>
      story.kind === "ran"
        ? [
            {
              heading: `### ${text(story.story.id)}: ${text(story.story.title)}`,
              left: story.left,
            },
          ]
        : [],
    ),
    ...(featureReview.kind === "ran"
      ? [{ heading: "### Feature review", left: featureReview.left }]
      : []),
  ].filter(({ left }) => left.deferred.length + left.declined.length > 0);
  if (groups.length === 0) return [["Nothing is left for a person."]];
  return groups.flatMap(({ heading, left }) => [
    [heading],
    ...left.deferred.map((finding) => findingItem("Deferred", finding)),
    ...left.declined.map(({ finding, reason }) =>
      findingItem("Declined", finding, reason),
    ),
  ]);
}

/**
 * A finding as an item of a list: its id, category, place and summary, then
 * a paragraph each for the polisher's reason if it declined the finding, its
 * evidence, quoted in a code block, and the lens's suggested fix.
 */
function findingItem(
  as: "Deferred" | "Declined",
  finding: Finding,
  reason?: string,
): string[] {
  const { id, category, summary, evidence, suggestedFix } = finding;
  const paragraphs = [
    [
      `- ${as} ${code(id)}, ${category}, in ${placeText(finding)}: ${text(summary)}`,
    ],
  ];
  if (reason !== undefined) {
    paragraphs.push([`The polisher's reason: ${text(reason)}`]);
  }
  if (evidence !== undefined) {
    paragraphs.push(
      [`Quoted from ${evidenceSourceText(evidence.source)}:`],
      fenced(evidence.quote),
    );
  }
  if (suggestedFix !== "") {
    paragraphs.push([`Suggested fix: ${text(suggestedFix)}`]);
  }
  // The item's later paragraphs sit at its content's offset, after `- `.
  return paragraphs
    .flatMap((lines, index) => (index === 0 ? lines : ["", ...lines]))
    .map((line, index) => (index === 0 || line === "" ? line : `  ${line}`));
}

/**
 * The file and lines a finding is about, as inline code, or `no file` when
 * it's about none.
 */
function placeText({ file, lines }: Finding): string {
  if (file === undefined) return "no file";
  return code(lines === undefined ? file : `${file}:${lines}`);
}

/**
 * A quote in a code block, kept word for word but for its line endings, which
 * become LF, and the one that ends it. Its fence is longer than any run of
 * backticks in it, so nothing in it closes the block.
 */
function fenced(quote: string): string[] {
  const body = quote.replaceAll(/\r\n?/gu, "\n").replace(/\n$/u, "");
  const fence = "`".repeat(Math.max(3, longestRun(body) + 1));
  return [fence, ...body.split("\n"), fence];
}

/** The longest run of backticks in some text: 0 if it has none. */
function longestRun(value: string): number {
  return Math.max(
    0,
    ...Array.from(value.matchAll(/`+/gu), ([run]) => run.length),
  );
}

/**
 * A story's or the feature review's time and tokens: a row for each step
 * and one for its total, then a link to each agent call's transcript, in the
 * order the calls started.
 */
function timeBlocks({
  steps,
  total,
}: {
  readonly steps: readonly StepTotals[];
  readonly total: Totals;
}): string[][] {
  if (steps.length === 0) return [["No agent call or check run."]];
  const calls = steps
    .flatMap((step) => (step.kind === "agent-calls" ? step.calls : []))
    .toSorted((a, b) => runOf(a.transcript) - runOf(b.transcript));
  return [
    [
      row(["Step", "Runs", "Time", "Tokens", "Cost"]),
      row(["---", "---:", "---:", "---:", "---:"]),
      ...steps.map((step) =>
        row([
          step.kind === "agent-calls"
            ? stepName(step.step)
            : `${step.tier} checks`,
          ...totalCells(step.totals),
        ]),
      ),
      row(["Total", ...totalCells(total)]),
    ],
    ...(calls.length === 0
      ? []
      : [[`Transcripts: ${calls.map(transcriptLink).join(", ")}`]]),
  ];
}

/** A total's Runs, Time, Tokens and Cost cells. */
function totalCells(total: Totals): string[] {
  return [
    String(total.agentCalls + total.checkRuns),
    durationText(total.durationMs),
    knownText(total.tokens, total.unknownTokens, total.agentCalls, (tokens) =>
      TOKENS.format(tokens),
    ),
    knownText(
      total.costUsd,
      total.unknownCost,
      total.agentCalls,
      (cost) => `$${cost.toFixed(2)}`,
    ),
  ];
}

/**
 * A figure that some agent calls may not have reported: `≥` the known part
 * when some didn't, `unknown` when none did, and nothing for check runs.
 */
function knownText(
  known: number,
  unknown: number,
  calls: number,
  format: (figure: number) => string,
): string {
  if (calls === 0) return "";
  if (unknown === calls) return "unknown";
  return unknown === 0 ? format(known) : `≥ ${format(known)}`;
}

/**
 * Tokens as every machine prints them, such as `18,683`, as the CLI prints
 * them in `src/presentation/cli/cli.ts`.
 */
const TOKENS = new Intl.NumberFormat("en-US");

/**
 * A link to an agent call's transcript, which is a POSIX path from the
 * drain's folder, where the summary is: its file's name, and what the call
 * came to unless it returned.
 */
function transcriptLink({
  transcript,
  outcome,
}: Extract<StepTotals, { kind: "agent-calls" }>["calls"][number]): string {
  const name = transcript
    .slice(transcript.lastIndexOf("/") + 1)
    .replace(/\.transcript\.jsonl$/u, "");
  const came = outcome === "returned" ? "" : ` (${outcomeText(outcome)})`;
  // In angle brackets, a target may hold spaces, but not a bracket unescaped.
  const target = transcript.replaceAll(/[\\<>]/gu, "\\$&");
  return `[${text(name)}${came}](<${target}>)`;
}

/** What an agent call that didn't return came to, in a transcript's link. */
function outcomeText(
  outcome: Exclude<AgentCallOutcome<unknown>["kind"], "returned">,
): string {
  switch (outcome) {
    case "failed":
      return "failed";
    case "ended-early":
      return "ended early";
    case "no-result":
      return "no valid result";
    case "rate-limited":
      return "hit the subscription limit";
    case "out-of-step":
      return "out of step";
    default:
      throw new Error(
        `An agent call of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}

/**
 * The sandbox's run counter that starts a transcript's file name, so the
 * calls sort in the order they started. A name without one sorts last.
 */
function runOf(transcript: string): number {
  const name = transcript.slice(transcript.lastIndexOf("/") + 1);
  const digits = /^\d+/u.exec(name)?.[0];
  return digits === undefined ? Number.MAX_SAFE_INTEGER : Number(digits);
}

/**
 * A duration, rounded down: tenths of a second under a minute, such as
 * `4.2 s`, then `2 min 5 s`, then `1 h 2 min`. It mirrors the CLI's, in
 * `src/presentation/cli/cli.ts`, which Infrastructure can't import.
 */
function durationText(ms: number): string {
  const seconds = Math.floor(ms / 1_000);
  if (seconds < 60) return `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A table's row, an empty cell holding one space. */
function row(cells: readonly string[]): string {
  return `|${cells.map((cell) => (cell === "" ? " " : ` ${cell} `)).join("|")}|`;
}

/**
 * Text from a story file or an agent, as Markdown shows it: on one line,
 * with each run of whitespace one space, and a backslash before each
 * character Markdown, GitHub's included, could read as markup, or as a
 * table's next cell. Such text never starts a line, so nothing can read it
 * as a list or a heading.
 */
function text(value: string): string {
  return value
    .replaceAll(/\s+/gu, " ")
    .trim()
    .replaceAll(/[\\`*_[\]<>|~&$#]/gu, "\\$&");
}

/**
 * A file, branch or id as inline code, on one line, between runs of
 * backticks longer than any in it, and with a space inside each when it
 * starts or ends with a backtick, which Markdown takes off again.
 */
function code(value: string): string {
  const oneLine = value.replaceAll(/\r\n?|\n/gu, " ");
  const ticks = "`".repeat(longestRun(oneLine) + 1);
  const space = oneLine.startsWith("`") || oneLine.endsWith("`") ? " " : "";
  return `${ticks}${space}${oneLine}${space}${ticks}`;
}

/**
 * A file, branch or id as inline code in a table's cell. GitHub's tables end
 * a cell at a pipe even in inline code, unless a backslash escapes it, which
 * the cell then drops.
 */
function cellCode(value: string): string {
  return code(value).replaceAll("|", "\\|");
}
