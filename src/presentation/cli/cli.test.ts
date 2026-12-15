import { expect, test } from "vitest";
import type { DrainFeatureEvent } from "../../application/drain-feature/types/drain-feature-event.ts";
import type { DrainFeatureResult } from "../../application/drain-feature/types/drain-feature-result.ts";
import { runCli } from "./cli.ts";

type SkipReason = Extract<
  DrainFeatureEvent,
  { kind: "story-skipped" }
>["reason"];
type StepSettings = Extract<
  DrainFeatureEvent,
  { kind: "step-started" }
>["settings"];
type StoryRunOutcome = Extract<
  DrainFeatureEvent,
  { kind: "story-run-ended" }
>["outcome"];

const LEDGER = { id: "ledger", title: "Record every agent call" };
/** The implementer's step settings when the config sets none. */
const SETTINGS: StepSettings = {
  model: "claude-opus-5-5",
  effort: "xhigh",
  compactAt: 200_000,
};
const STORY_BRANCH = "story/accounting/ledger";
const REASON =
  "the implementer's work isn't all on the host: the story branch's tree is 3f2a1c9 on the host and 8b7e6d5 in the sandbox";

test("says which model and effort a step starts with", async () => {
  const stdout = await stdoutOf([
    {
      kind: "step-started",
      story: LEDGER,
      step: "implementer",
      settings: {
        model: "claude-sonnet-5-5",
        effort: "max",
        maxTurns: 40,
        maxBudgetUsd: 2.5,
        compactAt: 250_000,
      },
    },
  ]);

  expect(stdout[0]).toBe(
    "ledger: implementer started (claude-sonnet-5-5, effort max)",
  );
});

test("says when drain retries an implementer's result, and how many retries a step gets", async () => {
  const events: readonly DrainFeatureEvent[] = [
    {
      kind: "step-started",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
    },
    {
      kind: "result-retry-started",
      story: LEDGER,
      step: "implementer",
      retry: 1,
      retries: 2,
      problem: { kind: "missing" },
    },
    {
      kind: "step-ended",
      story: LEDGER,
      step: "implementer",
      call: {
        kind: "returned",
        result: {
          outcome: { kind: "done" },
          criteria: [],
          summary: "Recorded every agent call.",
        },
        commits: 1,
      },
    },
  ];
  const stdout: string[] = [];

  await runCli(["run", "accounting"], {
    drainFeature: async (_, onEvent) => {
      for (const event of events) onEvent(event);
      return { kind: "nothing-ready", feature: { slug: "a", title: "A" } };
    },
    stdout: { write: (text) => stdout.push(text) },
    stderr: { write: () => {} },
  });

  expect(stdout.join("").split("\n").slice(0, 3)).toEqual([
    "ledger: implementer started (claude-opus-5-5, effort xhigh)",
    "ledger: implementer returned no valid result, retry 1 of 2",
    "ledger: implementer returned done, with 1 commit",
  ]);
});

test("says when a story's implementer ended out of step with the host, and why the story needs a human", async () => {
  const events: readonly DrainFeatureEvent[] = [
    {
      kind: "step-started",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
    },
    {
      kind: "step-ended",
      story: LEDGER,
      step: "implementer",
      call: {
        kind: "out-of-step",
        reason:
          "the story branch's tree is 3f2a1c9 on the host and 8b7e6d5 in the sandbox",
      },
    },
    {
      kind: "story-run-ended",
      story: LEDGER,
      storyBranch: STORY_BRANCH,
      outcome: { kind: "needs-human", reason: REASON },
    },
  ];
  const result: DrainFeatureResult = {
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    storyRuns: [
      {
        story: LEDGER,
        storyBranch: STORY_BRANCH,
        outcome: { kind: "needs-human", reason: REASON },
      },
    ],
    skipped: [],
  };
  const stdout: string[] = [];
  const stderr: string[] = [];

  const exitCode = await runCli(["run", "accounting"], {
    drainFeature: async (_, onEvent) => {
      for (const event of events) onEvent(event);
      return result;
    },
    stdout: { write: (text) => stdout.push(text) },
    stderr: { write: (text) => stderr.push(text) },
  });

  expect({
    exitCode,
    stdout: stdout.join("").split("\n"),
    stderr: stderr.join(""),
  }).toEqual({
    exitCode: 0,
    stdout: [
      "ledger: implementer started (claude-opus-5-5, effort xhigh)",
      "ledger: implementer ended out of step with the host",
      `ledger: needs a human: ${REASON} (see ${STORY_BRANCH})`,
      "Accounting: 0 drained, 1 needs a human, on feature/accounting",
      "",
    ],
    stderr: "",
  });
});

test("says when a step's agent call ended early, and why", async () => {
  const stdout = await stdoutOf([
    {
      kind: "step-ended",
      story: LEDGER,
      step: "implementer",
      call: { kind: "ended-early", terminalReason: "max_turns" },
    },
  ]);

  expect(stdout[0]).toBe("ledger: implementer ended early (max_turns)");
});

const TOTAL = { id: "total", title: "Total each story's tokens" };
const REPORT = { id: "report", title: "Sum up a drain" };
const BUDGET = { id: "budget", title: "Set a budget" };

test.each<[string, SkipReason, string]>([
  [
    "a story that needs a human",
    { kind: "waiting", on: [{ story: REPORT, status: "needs-human" }] },
    "total: skipped: it depends on report, which needs a human",
  ],
  [
    "stories that aren't drained",
    {
      kind: "waiting",
      on: [
        { story: LEDGER, status: "ready" },
        { story: REPORT, status: "in-progress" },
        { story: BUDGET, status: "draft" },
      ],
    },
    "total: skipped: it depends on ledger, which isn't drained, report, which is in progress, and budget, which is a draft",
  ],
  [
    "a status a person changed",
    { kind: "status-changed", status: "draft" },
    "total: skipped: its status changed to draft during the drain",
  ],
  [
    "a status the tracker can't write",
    {
      kind: "status-unwritable",
      reason: "docs/features/accounting/03-total.md: is missing",
    },
    "total: skipped: its status can't be written: docs/features/accounting/03-total.md: is missing",
  ],
])("says why a story was skipped, for %s", async (_, reason, line) => {
  const stdout = await stdoutOf([
    { kind: "story-skipped", story: TOTAL, reason },
  ]);

  expect(stdout[0]).toBe(line);
});

test("says when a story's status wasn't set to how its run ended, and why", async () => {
  const stdout = await stdoutOf([
    {
      kind: "status-not-written",
      story: LEDGER,
      status: "drained",
      reason: "it changed to draft during the drain",
    },
  ]);

  expect(stdout[0]).toBe(
    "ledger: its status wasn't set to drained: it changed to draft during the drain",
  );
});

test("says when a story's earlier story branch was kept as an attempt, and its new name", async () => {
  const stdout = await stdoutOf([
    {
      kind: "earlier-attempt-kept",
      story: REPORT,
      storyBranch: "story/accounting/report",
      keptAs: "story/accounting/report-attempt-1",
    },
  ]);

  expect(stdout[0]).toBe(
    "report: kept its earlier story branch as story/accounting/report-attempt-1",
  );
});

test.each<[string, DrainFeatureResult, string]>([
  [
    "only skipped stories",
    finished([], [TOTAL]),
    "Accounting: 0 drained, 1 skipped, on feature/accounting",
  ],
  [
    "stories that drained, need a human, and were skipped",
    finished(
      [
        { kind: "drained", summary: "Recorded every agent call." },
        { kind: "needs-human", reason: REASON },
      ],
      [TOTAL, BUDGET],
    ),
    "Accounting: 1 drained, 1 needs a human, 2 skipped, on feature/accounting",
  ],
])("counts a drain's stories, for %s", async (_, result, line) => {
  const stdout = await stdoutOf([], result);

  expect(stdout).toEqual([line, ""]);
});

/** What `drain run` prints for these events and this result, line by line. */
async function stdoutOf(
  events: readonly DrainFeatureEvent[],
  result: DrainFeatureResult = finished([], []),
): Promise<string[]> {
  const stdout: string[] = [];
  await runCli(["run", "accounting"], {
    drainFeature: async (_, onEvent) => {
      for (const event of events) onEvent(event);
      return result;
    },
    stdout: { write: (text) => stdout.push(text) },
    stderr: { write: () => {} },
  });
  return stdout.join("").split("\n");
}

/** A finished drain of the accounting feature. */
function finished(
  outcomes: readonly StoryRunOutcome[],
  skipped: readonly { readonly id: string; readonly title: string }[],
): DrainFeatureResult {
  return {
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    storyRuns: outcomes.map((outcome) => ({
      story: LEDGER,
      storyBranch: STORY_BRANCH,
      outcome,
    })),
    skipped: skipped.map((story) => ({
      story,
      reason: {
        kind: "waiting",
        on: [{ story: REPORT, status: "needs-human" }],
      },
    })),
  };
}
