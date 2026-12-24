import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { SkipReason } from "../../../domain/drains/drain-event/types/skip-reason.ts";
import type { DrainSummary } from "../../../domain/accounting/drain-summary/drain-summary.ts";
import type { StepTotals } from "../../../domain/accounting/drain-summary/types/step-totals.ts";
import type { SummarizedFeatureReview } from "../../../domain/accounting/drain-summary/types/summarized-feature-review.ts";
import type { SummarizedStory } from "../../../domain/accounting/drain-summary/types/summarized-story.ts";
import type { Totals } from "../../../domain/accounting/drain-summary/types/totals.ts";
import type { FeatureReviewOutcome } from "../../../domain/review/feature-review-outcome/feature-review-outcome.ts";
import type { AgentStep } from "../../../domain/agents/agent-step/agent-step.ts";
import { drainSummaryMarkdown } from "./drain-summary-markdown.ts";

test("writes a drain whose one story drained with no agent call: its story, that nothing is left for a person, and its time and tokens, each line ending in LF", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [ran("ledger", "Record every agent call")],
      featureReview: { kind: "not-run", because: "no-lens" },
    }),
  );

  expect(markdown).toBe(
    lines(
      "# Accounting: drain 2026-12-14T103205Z",
      "",
      "Feature branch: `feature/accounting`",
      "",
      "## Stories",
      "",
      "| Story | Title | Outcome |",
      "| --- | --- | --- |",
      "| `ledger` | Record every agent call | drained |",
      "",
      "Feature review: didn't run, since no lens in the config reviews a feature.",
      "",
      "## Left for a person",
      "",
      "Nothing is left for a person.",
      "",
      "## Time and tokens",
      "",
      "Times add up each agent call and check run. A story's lenses run in parallel, so its total is more than the time it took. Costs are estimates at list prices.",
      "",
      "### ledger: Record every agent call",
      "",
      "No agent call or check run.",
      "",
      "### The whole drain",
      "",
      "| Runs | Time | Tokens | Cost |",
      "| ---: | ---: | ---: | ---: |",
      "| 0 | 0.0 s | | |",
    ),
  );
});

test("gives each story's outcome: drained, needs a human with why and its story branch, or skipped with why", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [
        ran("ledger", "Record every agent call"),
        ran("report", "Sum up a drain", {
          outcome: {
            kind: "needs-human",
            reason: "the implementer asks: Which currency should totals use?",
          },
        }),
        skipped("total", "Total it", {
          kind: "waiting",
          on: [
            {
              story: { id: "report", title: "Sum up a drain" },
              status: "needs-human",
            },
          ],
        }),
        skipped("chart", "Chart it", {
          kind: "waiting",
          on: [
            { story: { id: "export", title: "Export" }, status: "draft" },
            { story: { id: "import", title: "Import" }, status: "in-progress" },
            { story: { id: "total", title: "Total it" }, status: "ready" },
          ],
        }),
        skipped("audit", "Audit it", {
          kind: "waiting",
          on: [{ story: { id: "sum", title: "Sum" }, status: "drained" }],
        }),
        skipped("export", "Export", {
          kind: "status-changed",
          status: "draft",
        }),
        skipped("import", "Import", {
          kind: "status-unwritable",
          reason: "the story file is\nread-only",
        }),
      ],
    }),
  );

  expect(section(markdown, "Stories")).toEqual([
    "| Story | Title | Outcome |",
    "| --- | --- | --- |",
    "| `ledger` | Record every agent call | drained |",
    "| `report` | Sum up a drain | needs a human: the implementer asks: Which currency should totals use? (see `story/accounting/report`) |",
    "| `total` | Total it | skipped: it depends on report, which needs a human |",
    "| `chart` | Chart it | skipped: it depends on export, which is a draft, import, which is in progress, and total, which isn't drained |",
    "| `audit` | Audit it | skipped: it depends on sum, which is drained |",
    "| `export` | Export | skipped: its status changed to draft during the drain |",
    "| `import` | Import | skipped: its status can't be written: the story file is read-only |",
    "",
    "Feature review: didn't run, since no story drained.",
  ]);
});

test.each<[string, SummarizedFeatureReview, string]>([
  [
    "landed",
    featureReviewThat({ kind: "landed" }),
    "Feature review: landed on `feature/accounting`.",
  ],
  [
    "nothing to land",
    featureReviewThat({ kind: "nothing-to-land" }),
    "Feature review: nothing to land.",
  ],
  [
    "needs a human",
    featureReviewThat({
      kind: "needs-human",
      reason: "its full checks fail after the polisher",
    }),
    "Feature review: needs a human: its full checks fail after the polisher (see `feature-review/accounting`).",
  ],
  [
    "didn't run, since no story drained",
    { kind: "not-run", because: "nothing-drained" },
    "Feature review: didn't run, since no story drained.",
  ],
  [
    "didn't run, since no lens reviews a feature",
    { kind: "not-run", because: "no-lens" },
    "Feature review: didn't run, since no lens in the config reviews a feature.",
  ],
])("says what the feature review came to: %s", (_, featureReview, line) => {
  const markdown = drainSummaryMarkdown(summaryWith({ featureReview }));

  expect(section(markdown, "Stories").at(-1)).toBe(line);
});

test("gives each story's and the feature review's time and tokens, step by step with a total, then links each transcript in the order the calls started, with what each came to unless it returned", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [
        ran("ledger", "Record every agent call", {
          steps: [
            agentCalls(
              "implementer",
              [["ledger/1-implementer.transcript.jsonl", "returned"]],
              {
                durationMs: 251_400,
                agentCalls: 1,
                tokens: 483_503,
                costUsd: 2.4637,
              },
            ),
            {
              kind: "check-runs",
              tier: "full",
              totals: totals({ durationMs: 24_300, checkRuns: 2 }),
            },
            agentCalls(
              "fixer",
              [
                ["ledger/4-fixer.transcript.jsonl", "failed"],
                ["ledger/6-fixer.transcript.jsonl", "returned"],
              ],
              {
                durationMs: 65_000,
                agentCalls: 2,
                tokens: 18_683,
                costUsd: 0.97,
                unknownTokens: 1,
                unknownCost: 1,
              },
            ),
            agentCalls(
              "completeness",
              [["ledger/5-completeness.transcript.jsonl", "ended-early"]],
              {
                durationMs: 3_725_000,
                agentCalls: 1,
                unknownTokens: 1,
                unknownCost: 1,
              },
            ),
            agentCalls(
              "polisher",
              [
                ["ledger/8-polisher.transcript.jsonl", "no-result"],
                ["ledger/9-polisher.transcript.jsonl", "out-of-step"],
              ],
              { durationMs: 900, agentCalls: 2, tokens: 1_000, costUsd: 0.1 },
            ),
          ],
          total: totals({
            durationMs: 4_066_600,
            agentCalls: 6,
            checkRuns: 2,
            tokens: 503_186,
            costUsd: 3.5337,
            unknownTokens: 2,
            unknownCost: 2,
          }),
        }),
        skipped("total", "Total it", {
          kind: "status-changed",
          status: "draft",
        }),
      ],
      featureReview: {
        ...featureReviewThat({ kind: "landed" }),
        steps: [
          agentCalls(
            "security",
            [["_feature-review/1-security.transcript.jsonl", "returned"]],
            { durationMs: 1_500, agentCalls: 1, tokens: 1_234, costUsd: 0.05 },
          ),
        ],
        total: totals({
          durationMs: 1_500,
          agentCalls: 1,
          tokens: 1_234,
          costUsd: 0.05,
        }),
      },
      total: totals({
        durationMs: 4_068_100,
        agentCalls: 7,
        checkRuns: 2,
        tokens: 504_420,
        costUsd: 3.5837,
        unknownTokens: 2,
        unknownCost: 2,
      }),
    }),
  );

  expect(section(markdown, "Time and tokens")).toEqual([
    "Times add up each agent call and check run. A story's lenses run in parallel, so its total is more than the time it took. Costs are estimates at list prices.",
    "",
    "### ledger: Record every agent call",
    "",
    "| Step | Runs | Time | Tokens | Cost |",
    "| --- | ---: | ---: | ---: | ---: |",
    "| implementer | 1 | 4 min 11 s | 483,503 | $2.46 |",
    "| full checks | 2 | 24.3 s | | |",
    "| fixer | 2 | 1 min 5 s | ≥ 18,683 | ≥ $0.97 |",
    "| completeness lens | 1 | 1 h 2 min | unknown | unknown |",
    "| polisher | 2 | 0.9 s | 1,000 | $0.10 |",
    "| Total | 8 | 1 h 7 min | ≥ 503,186 | ≥ $3.53 |",
    "",
    "Transcripts: [1-implementer](<ledger/1-implementer.transcript.jsonl>), [4-fixer (failed)](<ledger/4-fixer.transcript.jsonl>), [5-completeness (ended early)](<ledger/5-completeness.transcript.jsonl>), [6-fixer](<ledger/6-fixer.transcript.jsonl>), [8-polisher (no valid result)](<ledger/8-polisher.transcript.jsonl>), [9-polisher (out of step)](<ledger/9-polisher.transcript.jsonl>)",
    "",
    "### Feature review",
    "",
    "| Step | Runs | Time | Tokens | Cost |",
    "| --- | ---: | ---: | ---: | ---: |",
    "| security lens | 1 | 1.5 s | 1,234 | $0.05 |",
    "| Total | 1 | 1.5 s | 1,234 | $0.05 |",
    "",
    "Transcripts: [1-security](<_feature-review/1-security.transcript.jsonl>)",
    "",
    "### The whole drain",
    "",
    "| Runs | Time | Tokens | Cost |",
    "| ---: | ---: | ---: | ---: |",
    "| 9 | 1 h 7 min | ≥ 504,420 | ≥ $3.58 |",
  ]);
});

test("lists what each story and the feature review left for a person, the deferred then the declined findings, each with its place, the polisher's reason, its evidence quoted and the lens's suggested fix", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [
        ran("ledger", "Record every agent call", {
          left: {
            deferred: [
              {
                id: "completeness-1",
                lens: "completeness",
                category: "design",
                summary: "The README doesn't say where the ledger is.",
                file: "README.md",
                lines: "1",
                evidence: { source: "code", quote: "# Scratch repo\n" },
                suggestedFix: "Say where the ledger is.",
              },
            ],
            declined: [
              {
                finding: {
                  id: "conventions-3",
                  lens: "conventions",
                  category: "convention",
                  summary: "The line has no full stop.",
                  file: "ledger.txt",
                  lines: "1",
                  evidence: {
                    source: "code",
                    quote: "Record every agent call",
                  },
                  suggestedFix: "",
                },
                reason:
                  "The line's text is the story's own, so a full stop would change it.",
              },
            ],
          },
        }),
        ran("export", "Export it"),
        ran("report", "Sum up a drain", {
          outcome: { kind: "needs-human", reason: "it asks a question" },
          left: {
            deferred: [
              {
                id: "security-1",
                lens: "security",
                category: "security",
                summary: "Totals aren't checked.",
                evidence: {
                  source: "acceptance criterion",
                  quote: "Totals are checked",
                },
                suggestedFix: "",
              },
            ],
            declined: [],
          },
        }),
      ],
      featureReview: {
        ...featureReviewThat({ kind: "landed" }),
        left: {
          deferred: [
            {
              id: "conventions-1",
              lens: "conventions",
              category: "design",
              summary: "The README has no usage section.",
              file: "README.md",
              suggestedFix: "",
            },
          ],
          declined: [
            {
              finding: {
                id: "security-1",
                lens: "security",
                category: "convention",
                summary: "The totals file has no header.",
                file: "totals.csv",
                lines: "1-3",
                evidence: {
                  source: "feature description",
                  quote: "Keep count.\n\nOf every token.\n",
                },
                suggestedFix: "Add a header.",
              },
              reason: "A header would break the importer.",
            },
          ],
        },
      },
    }),
  );

  expect(section(markdown, "Left for a person")).toEqual([
    "### ledger: Record every agent call",
    "",
    "- Deferred `completeness-1`, design, in `README.md:1`: The README doesn't say where the ledger is.",
    "",
    "  Quoted from code:",
    "",
    "  ```",
    "  # Scratch repo",
    "  ```",
    "",
    "  Suggested fix: Say where the ledger is.",
    "",
    "- Declined `conventions-3`, convention, in `ledger.txt:1`: The line has no full stop.",
    "",
    "  The polisher's reason: The line's text is the story's own, so a full stop would change it.",
    "",
    "  Quoted from code:",
    "",
    "  ```",
    "  Record every agent call",
    "  ```",
    "",
    "### report: Sum up a drain",
    "",
    "- Deferred `security-1`, security, in no file: Totals aren't checked.",
    "",
    "  Quoted from an acceptance criterion:",
    "",
    "  ```",
    "  Totals are checked",
    "  ```",
    "",
    "### Feature review",
    "",
    "- Deferred `conventions-1`, design, in `README.md`: The README has no usage section.",
    "",
    "- Declined `security-1`, convention, in `totals.csv:1-3`: The totals file has no header.",
    "",
    "  The polisher's reason: A header would break the importer.",
    "",
    "  Quoted from the feature's description:",
    "",
    "  ```",
    "  Keep count.",
    "",
    "  Of every token.",
    "  ```",
    "",
    "  Suggested fix: Add a header.",
  ]);
});

test("escapes what Markdown would read in text from a story file or an agent, wherever it goes, and puts it on one line, so it shows as written", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      feature: { slug: "accounting", title: "Count *every*\r\ntoken" },
      stories: [
        ran("ledger", "Sum | it #", {
          outcome: {
            kind: "needs-human",
            reason: "use <b>bold</b> &lt; $1 ~~old~~\r\n  now",
          },
          left: {
            deferred: [
              {
                id: "security-1",
                lens: "security",
                category: "security",
                summary: "a_b [x](y) c\\d `e` # f",
                suggestedFix: "Write <script>alert(1)</script>.",
              },
            ],
            declined: [],
          },
        }),
      ],
    }),
  );

  const all = markdown.split("\n");
  expect(all[0]).toBe("# Count \\*every\\* token: drain 2026-12-14T103205Z");
  expect(section(markdown, "Stories")[2]).toBe(
    "| `ledger` | Sum \\| it \\# | needs a human: use \\<b\\>bold\\</b\\> \\&lt; \\$1 \\~\\~old\\~\\~ now (see `story/accounting/ledger`) |",
  );
  expect(section(markdown, "Left for a person")).toEqual([
    "### ledger: Sum \\| it \\#",
    "",
    "- Deferred `security-1`, security, in no file: a\\_b \\[x\\](y) c\\\\d \\`e\\` \\# f",
    "",
    "  Suggested fix: Write \\<script\\>alert(1)\\</script\\>.",
  ]);
  expect(all).toContain("### ledger: Sum \\| it \\#");
});

test("puts a file, branch or id in inline code that its own backticks can't end, on one line, escaping a pipe only in a table's cell, where it would end the cell", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      featureBranch: "feature/`odd`",
      stories: [
        ran("a|b", "Pipes", {
          storyBranch: "story/accounting/a|b",
          outcome: { kind: "needs-human", reason: "it asks" },
          left: {
            deferred: [
              {
                id: "x``y",
                lens: "security",
                category: "security",
                summary: "Odd.",
                file: "src/a|b\r\nc.ts",
                suggestedFix: "",
              },
            ],
            declined: [],
          },
        }),
      ],
    }),
  );

  expect(markdown.split("\n")[2]).toBe("Feature branch: `` feature/`odd` ``");
  expect(section(markdown, "Stories")[2]).toBe(
    "| `a\\|b` | Pipes | needs a human: it asks (see `story/accounting/a\\|b`) |",
  );
  expect(section(markdown, "Left for a person")).toEqual([
    "### a\\|b: Pipes",
    "",
    "- Deferred ```x``y```, security, in `src/a|b c.ts`: Odd.",
  ]);
});

test("quotes evidence word for word in a code block whose fence is longer than any run of backticks in it, with LF line ends", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [
        ran("ledger", "Record every agent call", {
          left: {
            deferred: [
              {
                id: "conventions-1",
                lens: "conventions",
                category: "convention",
                summary: "A fence in a string.",
                evidence: {
                  source: "check output",
                  quote: "const fence = ```;\r\n  indented\r\rlast\r\n",
                },
                suggestedFix: "",
              },
            ],
            declined: [],
          },
        }),
      ],
    }),
  );

  expect(section(markdown, "Left for a person")).toEqual([
    "### ledger: Record every agent call",
    "",
    "- Deferred `conventions-1`, convention, in no file: A fence in a string.",
    "",
    "  Quoted from check output:",
    "",
    "  ````",
    "  const fence = ```;",
    "    indented",
    "",
    "  last",
    "  ````",
  ]);
});

test("links a transcript whose path holds a space, or angle brackets, as it is", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [
        ran("a b", "Spaces", {
          steps: [
            agentCalls(
              "implementer",
              [
                ["a b/1-implementer.transcript.jsonl", "returned"],
                ["a<b>\\c/2-implementer.transcript.jsonl", "returned"],
              ],
              { agentCalls: 2 },
            ),
          ],
          total: totals({ agentCalls: 2 }),
        }),
      ],
    }),
  );

  expect(markdown).toContain(
    "Transcripts: [1-implementer](<a b/1-implementer.transcript.jsonl>), [2-implementer](<a\\<b\\>\\\\c/2-implementer.transcript.jsonl>)\n",
  );
});

test("links the transcript of an agent call that hit the subscription limit, saying so", () => {
  const markdown = drainSummaryMarkdown(
    summaryWith({
      stories: [
        ran("ledger", "Record every agent call", {
          steps: [
            agentCalls(
              "implementer",
              [
                ["ledger/1-implementer.transcript.jsonl", "rate-limited"],
                ["ledger/2-implementer.transcript.jsonl", "returned"],
              ],
              { agentCalls: 2 },
            ),
          ],
          total: totals({ agentCalls: 2 }),
        }),
      ],
    }),
  );

  expect(markdown).toContain(
    "Transcripts: [1-implementer (hit the subscription limit)](<ledger/1-implementer.transcript.jsonl>), [2-implementer](<ledger/2-implementer.transcript.jsonl>)\n",
  );
});

/**
 * The lines of a section, from the line after its `## <heading>` and the
 * blank one after that, to the one before the next section's blank line.
 */
function section(markdown: string, heading: string): string[] {
  const all = markdown.split("\n");
  const start = all.indexOf(`## ${heading}`);
  if (start === -1) throw new Error(`No section ${heading}.`);
  const next = all.findIndex(
    (line, index) => index > start && line.startsWith("## "),
  );
  return all.slice(start + 2, next === -1 ? -1 : next - 1);
}

/** Lines of text, each ending in LF. */
function lines(...texts: readonly string[]): string {
  return texts.map((text) => `${text}\n`).join("");
}

/**
 * A story that ran and drained, with no ledger line and no finding, unless
 * it gives its own.
 */
function ran(
  id: string,
  title: string,
  given: Partial<Extract<SummarizedStory, { kind: "ran" }>> = {},
): SummarizedStory {
  return {
    kind: "ran",
    story: { id, title },
    storyBranch: `story/accounting/${id}`,
    outcome: { kind: "drained", summary: `Drained ${id}.` },
    left: { deferred: [], declined: [] },
    steps: [],
    total: totals({}),
    ...given,
  };
}

/** A ready story the drain skipped, and why. */
function skipped(
  id: string,
  title: string,
  reason: SkipReason,
): SummarizedStory {
  return { kind: "skipped", story: { id, title }, reason };
}

/**
 * A feature review that came to this, with nothing left for a person and no
 * ledger line.
 */
function featureReviewThat(
  outcome: FeatureReviewOutcome,
): Extract<SummarizedFeatureReview, { kind: "ran" }> {
  return {
    kind: "ran",
    featureReviewBranch: "feature-review/accounting",
    outcome,
    left: { deferred: [], declined: [] },
    steps: [],
    total: totals({}),
  };
}

/**
 * A step's agent calls, each by its transcript and what it came to, with
 * these totals.
 */
function agentCalls(
  step: AgentStep,
  calls: readonly (readonly [string, AgentCallOutcome<unknown>["kind"]])[],
  figures: Partial<Totals>,
): StepTotals {
  return {
    kind: "agent-calls",
    step,
    calls: calls.map(([transcript, outcome]) => ({ transcript, outcome })),
    totals: totals(figures),
  };
}

/** Totals with these figures, and 0 for every other. */
function totals(figures: Partial<Totals>): Totals {
  return {
    durationMs: 0,
    agentCalls: 0,
    checkRuns: 0,
    tokens: 0,
    costUsd: 0,
    unknownTokens: 0,
    unknownCost: 0,
    ...figures,
  };
}

/**
 * The accounting feature's drain summary, with no story, a feature review
 * that didn't run since nothing drained, and no ledger line, unless it gives
 * its own.
 */
function summaryWith(given: Partial<DrainSummary>): DrainSummary {
  return {
    drain: "2026-12-14T103205Z",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    stories: [],
    featureReview: { kind: "not-run", because: "nothing-drained" },
    total: totals({}),
    ...given,
  };
}
