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
type StoryHeadingOrNull = Extract<
  DrainFeatureEvent,
  { kind: "step-started" }
>["story"];
type AgentStepOf = Extract<DrainFeatureEvent, { kind: "step-started" }>["step"];

const LEDGER = { id: "ledger", title: "Record every agent call" };
/** The implementer's step settings when the config sets none. */
const SETTINGS: StepSettings = {
  model: "claude-opus-5-5",
  effort: "xhigh",
  compactAt: 200_000,
};
const STORY_BRANCH = "story/accounting/ledger";
/** Where a drain's summary is, from the repo's root, as Windows gives it. */
const DRAIN_SUMMARY = ".sandcastle-drain\\runs\\2026-12-14T103205Z\\summary.md";
const REASON =
  "the implementer's work isn't all on the host: the sandbox's branch has tree 3f2a1c9 on the host and 8b7e6d5 in the sandbox";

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
          "the sandbox's branch has tree 3f2a1c9 on the host and 8b7e6d5 in the sandbox",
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
    drainSummary: DRAIN_SUMMARY,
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
      `Drain summary: ${DRAIN_SUMMARY}`,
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

test("says when a step's agent call hit the subscription limit, the window that ran out, until when drain waits, in UTC, and for how long, then when its session resumes", async () => {
  const stdout = await stdoutOf([
    {
      kind: "limit-wait-started",
      story: LEDGER,
      step: "implementer",
      limit: { window: "five-hour", resetsAt: "2026-12-21T14:30:00.000Z" },
      until: "2026-12-21T14:30:10.000Z",
      waitMs: 7_990_000,
    },
    { kind: "limit-retry-started", story: LEDGER, step: "implementer" },
  ]);

  expect(stdout.slice(0, 2)).toEqual([
    "ledger: implementer hit the subscription limit (five-hour window), waiting until 2026-12-21 14:30 UTC (2 h 13 min)",
    "ledger: the subscription limit has reset, so the implementer resumes its session",
  ]);
});

test.each<[string, StoryHeadingOrNull, AgentStepOf, string, number, string[]]>([
  [
    "a lens's agent call hit the subscription limit, for more than a day, until a time it rounds down to the minute",
    LEDGER,
    "security",
    "2026-12-23T09:59:59.999Z",
    187_800_000,
    [
      "ledger: security lens hit the subscription limit (seven-day window), waiting until 2026-12-23 09:59 UTC (52 h 10 min)",
      "ledger: the subscription limit has reset, so the security lens resumes its session",
    ],
  ],
  [
    "the feature review's agent call hit the subscription limit, whose reset has already passed",
    null,
    "polisher",
    "2026-12-21T14:30:10.000Z",
    0,
    [
      "feature review: polisher hit the subscription limit (seven-day window), waiting until 2026-12-21 14:30 UTC (0.0 s)",
      "feature review: the subscription limit has reset, so the polisher resumes its session",
    ],
  ],
])("says when %s", async (_, story, step, until, waitMs, said) => {
  const stdout = await stdoutOf([
    {
      kind: "limit-wait-started",
      story,
      step,
      limit: { window: "seven-day", resetsAt: until },
      until,
      waitMs,
    },
    { kind: "limit-retry-started", story, step },
  ]);

  expect(stdout.slice(0, 2)).toEqual(said);
});

test("says when a step's agent call hit the subscription limit", async () => {
  const stdout = await stdoutOf([
    {
      kind: "step-ended",
      story: LEDGER,
      step: "implementer",
      call: { kind: "rate-limited", commits: 1, session: "session-ledger" },
    },
  ]);

  expect(stdout[0]).toBe("ledger: implementer hit the subscription limit");
});

/** An implementer's agent call that took 4.25 s, as its event gives it. */
function agentCallEnded(
  call: Partial<
    Extract<DrainFeatureEvent, { kind: "agent-call-ended" }>["call"]
  > = {},
): DrainFeatureEvent {
  return {
    kind: "agent-call-ended",
    story: LEDGER,
    step: "implementer",
    settings: SETTINGS,
    call: {
      outcome: { kind: "ended-early", terminalReason: "max_turns" },
      startedAt: "2026-12-14T10:32:07.250Z",
      durationMs: 4_250,
      tokens: {
        input: 1_204,
        output: 18_311,
        cacheRead: 402_118,
        cacheWrite: 61_870,
      },
      costUsd: 2.4637,
      turns: 41,
      terminalReason: "max_turns",
      compactions: 1,
      transcript: "ledger/1-implementer.transcript.jsonl",
      ...call,
    },
  };
}

test.each([
  [4_250, "4.2 s"],
  [59_999, "59.9 s"],
  [60_000, "1 min 0 s"],
  [125_900, "2 min 5 s"],
  [3_599_999, "59 min 59 s"],
  [3_725_000, "1 h 2 min"],
])(
  "says what an agent call of %i ms took: its time, all its tokens and its cost",
  async (durationMs, time) => {
    const stdout = await stdoutOf([agentCallEnded({ durationMs })]);

    expect(stdout[0]).toBe(
      `ledger: implementer's agent call: ${time}, 483,503 tokens, ~$2.46`,
    );
  },
);

test("says when an agent call's tokens aren't known", async () => {
  const stdout = await stdoutOf([
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      // Cut off before its `result` event.
      call: {
        outcome: { kind: "failed", reason: "claude-code exited with code 1" },
        startedAt: "2026-12-14T10:36:30.000Z",
        durationMs: 3_750,
        compactions: 0,
        transcript: "ledger/2-implementer.transcript.jsonl",
      },
    },
  ]);

  expect(stdout[0]).toBe(
    "ledger: implementer's agent call: 3.7 s, tokens unknown",
  );
});

test("says when an agent call isn't in the ledger, and why", async () => {
  const stdout = await stdoutOf([
    {
      kind: "ledger-not-written",
      story: LEDGER,
      about: { kind: "agent-call", step: "implementer" },
      reason:
        "ENOSPC: no space left on device,\n  write '.sandcastle-drain/runs/2026-12-14T103205Z/ledger.jsonl'",
    },
  ]);

  expect(stdout[0]).toBe(
    "ledger: an agent call of the implementer isn't in the ledger: ENOSPC: no space left on device, write '.sandcastle-drain/runs/2026-12-14T103205Z/ledger.jsonl'",
  );
});

/** The fixer's step settings when the config sets none. */
const FIXER: StepSettings = { ...SETTINGS, effort: "high" };

test("prefixes a feature review's events with `feature review: `", async () => {
  const stdout = await stdoutOf([
    { kind: "setup-ended", story: null, run: SETUP_PASSES },
    { kind: "check-run-ended", story: null, run: FIXED_FAILS },
    {
      kind: "step-started",
      story: null,
      step: "polisher",
      settings: SETTINGS,
    },
    {
      kind: "result-retry-started",
      story: null,
      step: "polisher",
      retry: 1,
      retries: 2,
      problem: { kind: "missing" },
    },
    {
      kind: "agent-call-ended",
      story: null,
      step: "polisher",
      settings: SETTINGS,
      call: {
        outcome: { kind: "failed", reason: "claude-code exited with code 1" },
        startedAt: "2026-12-14T10:40:00.000Z",
        durationMs: 2_000,
        compactions: 0,
        transcript: "_feature-review/9-polisher.transcript.jsonl",
      },
    },
    {
      kind: "ledger-not-written",
      story: null,
      about: { kind: "agent-call", step: "polisher" },
      reason: "ENOSPC: no space left on device",
    },
    {
      kind: "step-ended",
      story: null,
      step: "polisher",
      call: { kind: "failed", reason: "claude-code exited with code 1" },
    },
    {
      kind: "review-round-ended",
      story: null,
      round: 1,
      triage: { polisher: [], deferred: [], dropped: [] },
      reopened: [],
    },
  ]);

  expect(stdout.slice(0, 8)).toEqual([
    "feature review: setup passed, 3.1 s",
    "feature review: full check fixed failed (exit 1), 0.4 s",
    "feature review: polisher started (claude-opus-5-5, effort xhigh)",
    "feature review: polisher returned no valid result, retry 1 of 2",
    "feature review: polisher's agent call: 2.0 s, tokens unknown",
    "feature review: an agent call of the polisher isn't in the ledger: ENOSPC: no space left on device",
    "feature review: polisher failed",
    "feature review: review round 1: 0 findings for the polisher, 0 deferred, 0 dropped",
  ]);
});

/** The full check `fixed`'s run, which took 0.4 s and failed with exit 1. */
const FIXED_FAILS: Extract<
  DrainFeatureEvent,
  { kind: "check-run-ended" }
>["run"] = {
  check: { name: "fixed", command: "test -f fixed.txt" },
  tier: "full",
  startedAt: "2026-12-14T10:33:00.000Z",
  durationMs: 400,
  outcome: { kind: "failed", exitCode: 1 },
  output: "FAIL fixed.txt is missing\n",
  log: "ledger/3-full-fixed.log",
};

/** The setup's run, which took 3.1 s and passed. */
const SETUP_PASSES: Extract<DrainFeatureEvent, { kind: "setup-ended" }>["run"] =
  {
    command: "npm ci",
    startedAt: "2026-12-14T10:32:05.000Z",
    durationMs: 3_150,
    outcome: { kind: "passed" },
    output: "added 12 packages\n",
    log: "ledger/setup.log",
  };

test.each<[string, DrainFeatureEvent, string]>([
  [
    "setup that passed",
    { kind: "setup-ended", story: LEDGER, run: SETUP_PASSES },
    "ledger: setup passed, 3.1 s",
  ],
  [
    "setup that failed",
    {
      kind: "setup-ended",
      story: LEDGER,
      run: { ...SETUP_PASSES, outcome: { kind: "failed", exitCode: 1 } },
    },
    "ledger: setup failed (exit 1), 3.1 s",
  ],
  [
    "a full check that failed",
    { kind: "check-run-ended", story: LEDGER, run: FIXED_FAILS },
    "ledger: full check fixed failed (exit 1), 0.4 s",
  ],
  [
    "a full check that passed",
    {
      kind: "check-run-ended",
      story: LEDGER,
      run: { ...FIXED_FAILS, durationMs: 300, outcome: { kind: "passed" } },
    },
    "ledger: full check fixed passed, 0.3 s",
  ],
  [
    "the fixer's step, as it starts, with its run",
    {
      kind: "step-started",
      story: LEDGER,
      step: "fixer",
      settings: FIXER,
      run: { number: 1, of: 5 },
    },
    "ledger: fixer started (claude-opus-5-5, effort high), run 1 of 5",
  ],
  [
    "a fixer's agent call",
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "fixer",
      settings: FIXER,
      call: {
        outcome: { kind: "returned", result: null, commits: 1 },
        startedAt: "2026-12-14T10:33:01.000Z",
        durationMs: 4_250,
        tokens: { input: 3, output: 500, cacheRead: 20_000, cacheWrite: 1_497 },
        costUsd: 0.5,
        turns: 9,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/4-fixer.transcript.jsonl",
      },
    },
    "ledger: fixer's agent call: 4.2 s, 22,000 tokens, ~$0.50",
  ],
  [
    "the fixer's step, ended with a commit",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "fixer",
      call: { kind: "returned", result: null, commits: 1 },
    },
    "ledger: fixer finished, with 1 commit",
  ],
  [
    "the fixer's step, ended with commits",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "fixer",
      call: { kind: "returned", result: null, commits: 3 },
    },
    "ledger: fixer finished, with 3 commits",
  ],
  [
    "the fixer's step, ended with no commit",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "fixer",
      call: { kind: "returned", result: null, commits: 0 },
    },
    "ledger: fixer finished, with no commit",
  ],
  [
    "the fixer's step, failed",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "fixer",
      call: { kind: "failed", reason: "claude-code exited with code 1" },
    },
    "ledger: fixer failed",
  ],
  [
    "the fixer's step, ended out of step",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "fixer",
      call: { kind: "out-of-step", reason: "the story branch is gone" },
    },
    "ledger: fixer ended out of step with the host",
  ],
  [
    "a check run's line that isn't in the ledger",
    {
      kind: "ledger-not-written",
      story: LEDGER,
      about: { kind: "check-run", check: "fixed" },
      reason: "ENOSPC: no space left on device",
    },
    "ledger: a run of the check fixed isn't in the ledger: ENOSPC: no space left on device",
  ],
])("says what became of %s", async (_, event, line) => {
  const stdout = await stdoutOf([event]);

  expect(stdout[0]).toBe(line);
});

/** A lens's finding that's no use but to count. */
const FINDING = {
  id: "security-1",
  lens: "security",
  category: "performance",
  summary: "The ledger reads its whole file for each line.",
  suggestedFix: "",
} as const;

/** A lens's step settings when the config sets none. */
const LENS_SETTINGS: StepSettings = { ...SETTINGS, effort: "high" };

test.each<[string, DrainFeatureEvent, string]>([
  [
    "a review round, as it starts, with a lens that doesn't apply",
    {
      kind: "review-round-started",
      story: LEDGER,
      round: 1,
      lenses: ["completeness", "conventions", "security"],
      notApplicable: [{ lens: "ui-ux", because: "no-ui-file-changed" }],
    },
    "ledger: review round 1: completeness, conventions and security (ui-ux doesn't apply: no changed file matches ui)",
  ],
  [
    "a review round, as it starts, in a repo with no UI globs",
    {
      kind: "review-round-started",
      story: LEDGER,
      round: 1,
      lenses: ["security"],
      notApplicable: [{ lens: "ui-ux", because: "no-ui-globs" }],
    },
    "ledger: review round 1: security (ui-ux doesn't apply: ui isn't set)",
  ],
  [
    "the feature review's round, as it starts, without UI/UX",
    {
      kind: "review-round-started",
      story: null,
      round: 1,
      lenses: ["completeness", "conventions", "security"],
      notApplicable: [{ lens: "ui-ux", because: "not-in-feature-review" }],
    },
    "feature review: review round 1: completeness, conventions and security (ui-ux isn't part of the feature review)",
  ],
  [
    "a review round, as it starts, with every lens",
    {
      kind: "review-round-started",
      story: LEDGER,
      round: 1,
      lenses: ["completeness", "conventions", "security", "ui-ux"],
      notApplicable: [],
    },
    "ledger: review round 1: completeness, conventions, security and ui-ux",
  ],
  [
    "a re-review, as it starts, with the lenses it leaves out",
    {
      kind: "review-round-started",
      story: LEDGER,
      round: 2,
      lenses: ["conventions", "security"],
      notApplicable: [
        { lens: "completeness", because: "nothing-routed" },
        { lens: "ui-ux", because: "nothing-routed" },
      ],
    },
    "ledger: review round 2: conventions and security (completeness doesn't re-run: none of its findings went to the polisher; ui-ux doesn't re-run: none of its findings went to the polisher)",
  ],
  [
    "a lens's step, as it starts",
    {
      kind: "step-started",
      story: LEDGER,
      step: "ui-ux",
      settings: LENS_SETTINGS,
    },
    "ledger: ui-ux lens started (claude-opus-5-5, effort high)",
  ],
  [
    "a lens's result retry",
    {
      kind: "result-retry-started",
      story: LEDGER,
      step: "security",
      retry: 2,
      retries: 2,
      problem: { kind: "missing" },
    },
    "ledger: security lens returned no valid result, retry 2 of 2",
  ],
  [
    "a lens's agent call",
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "security",
      settings: LENS_SETTINGS,
      call: {
        outcome: {
          kind: "returned",
          result: { findings: [], earlier: [] },
          commits: 0,
        },
        startedAt: "2026-12-14T10:40:00.000Z",
        durationMs: 241_000,
        tokens: {
          input: 10,
          output: 20_000,
          cacheRead: 300_000,
          cacheWrite: 0,
        },
        costUsd: 3.5,
        compactions: 0,
        transcript: "ledger/6-security.transcript.jsonl",
      },
    },
    "ledger: security lens's agent call: 4 min 1 s, 320,010 tokens, ~$3.50",
  ],
  [
    "a lens's agent call's line that isn't in the ledger",
    {
      kind: "ledger-not-written",
      story: LEDGER,
      about: { kind: "agent-call", step: "conventions" },
      reason: "ENOSPC: no space left on device",
    },
    "ledger: an agent call of the conventions lens isn't in the ledger: ENOSPC: no space left on device",
  ],
  [
    "a lens's step that found two problems",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "completeness",
      call: {
        kind: "returned",
        result: { findings: [FINDING, FINDING], earlier: [] },
        commits: 0,
      },
    },
    "ledger: completeness lens returned 2 findings",
  ],
  [
    "a lens's step that found one problem",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "security",
      call: {
        kind: "returned",
        result: { findings: [FINDING], earlier: [] },
        commits: 0,
      },
    },
    "ledger: security lens returned 1 finding",
  ],
  [
    "a lens's step that found nothing",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "security",
      call: {
        kind: "returned",
        result: { findings: [], earlier: [] },
        commits: 0,
      },
    },
    "ledger: security lens returned no findings",
  ],
  [
    "a lens's step that left its branch out of step",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "security",
      call: {
        kind: "out-of-step",
        reason: "it changed the sandbox's clone: x",
      },
    },
    "ledger: security lens left its branch out of step",
  ],
  [
    "a lens's step that failed",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "conventions",
      call: { kind: "failed", reason: "claude-code exited with code 1" },
    },
    "ledger: conventions lens failed",
  ],
  [
    "a review round, as it ends",
    {
      kind: "review-round-ended",
      story: LEDGER,
      round: 1,
      triage: {
        polisher: [],
        deferred: [FINDING, FINDING, FINDING],
        dropped: [
          { finding: FINDING, because: "suggestion" },
          { finding: FINDING, because: "no-evidence" },
        ],
      },
      reopened: [],
    },
    "ledger: review round 1: 0 findings for the polisher, 3 deferred, 2 dropped",
  ],
  [
    "a review round with one finding for the polisher, as it ends",
    {
      kind: "review-round-ended",
      story: LEDGER,
      round: 1,
      triage: { polisher: [FINDING], deferred: [], dropped: [] },
      reopened: [],
    },
    "ledger: review round 1: 1 finding for the polisher, 0 deferred, 0 dropped",
  ],
  [
    "a re-review that reopened two findings, as it ends",
    {
      kind: "review-round-ended",
      story: LEDGER,
      round: 2,
      triage: { polisher: [FINDING], deferred: [], dropped: [] },
      reopened: [FINDING, FINDING],
    },
    "ledger: review round 2: 1 finding for the polisher, 2 reopened, 0 deferred, 0 dropped",
  ],
])("says what became of %s", async (_, event, line) => {
  const stdout = await stdoutOf([event]);

  expect(stdout[0]).toBe(line);
});

/** The polisher's step settings when the config sets none. */
const POLISHER: StepSettings = { ...SETTINGS, effort: "high" };

/** The polisher's dispositions: fixed `fixed` findings, declined `declined`. */
function dispositions(fixed: number, declined: number) {
  return [
    ...Array.from({ length: fixed }, (_, index) => ({
      findingId: `security-${index + 1}`,
      outcome: "fixed" as const,
      reason: "Read the file once.",
    })),
    ...Array.from({ length: declined }, (_, index) => ({
      findingId: `conventions-${index + 1}`,
      outcome: "declined" as const,
      reason: "It would add scope.",
    })),
  ];
}

test.each<[string, DrainFeatureEvent, string]>([
  [
    "the polisher's step, as it starts",
    {
      kind: "step-started",
      story: LEDGER,
      step: "polisher",
      settings: POLISHER,
    },
    "ledger: polisher started (claude-opus-5-5, effort high)",
  ],
  [
    "the polisher's result retry",
    {
      kind: "result-retry-started",
      story: LEDGER,
      step: "polisher",
      retry: 1,
      retries: 2,
      problem: {
        kind: "fails-schema",
        detail: "✖ no disposition for security-2\n  → at dispositions",
        block: "{}",
      },
    },
    "ledger: polisher returned no valid result, retry 1 of 2",
  ],
  [
    "the polisher's agent call",
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "polisher",
      settings: POLISHER,
      call: {
        outcome: {
          kind: "returned",
          result: { dispositions: dispositions(1, 1) },
          commits: 1,
        },
        startedAt: "2026-12-14T10:45:00.000Z",
        durationMs: 62_000,
        tokens: { input: 5, output: 4_000, cacheRead: 60_000, cacheWrite: 0 },
        costUsd: 1.25,
        compactions: 0,
        transcript: "ledger/9-polisher.transcript.jsonl",
      },
    },
    "ledger: polisher's agent call: 1 min 2 s, 64,005 tokens, ~$1.25",
  ],
  [
    "the polisher's step that fixed a finding and declined another",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: {
        kind: "returned",
        result: { dispositions: dispositions(1, 1) },
        commits: 1,
      },
    },
    "ledger: polisher fixed 1 finding and declined 1, with 1 commit",
  ],
  [
    "the polisher's step that fixed findings and declined others",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: {
        kind: "returned",
        result: { dispositions: dispositions(2, 3) },
        commits: 3,
      },
    },
    "ledger: polisher fixed 2 findings and declined 3, with 3 commits",
  ],
  [
    "the polisher's step that fixed every finding",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: {
        kind: "returned",
        result: { dispositions: dispositions(2, 0) },
        commits: 2,
      },
    },
    "ledger: polisher fixed 2 findings, with 2 commits",
  ],
  [
    "the polisher's step that declined every finding",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: {
        kind: "returned",
        result: { dispositions: dispositions(0, 2) },
        commits: 0,
      },
    },
    "ledger: polisher declined 2 findings, with no commit",
  ],
  [
    "the polisher's step that declined its one finding",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: {
        kind: "returned",
        result: { dispositions: dispositions(0, 1) },
        commits: 0,
      },
    },
    "ledger: polisher declined 1 finding, with no commit",
  ],
  [
    "the polisher's step that gave no valid result",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: {
        kind: "no-result",
        problem: { kind: "missing" },
        commits: 1,
        session: "9015e55a-1ed9-4c4e-8f00-000000000005",
      },
    },
    "ledger: polisher returned no valid result",
  ],
  [
    "the polisher's step that ended out of step",
    {
      kind: "step-ended",
      story: LEDGER,
      step: "polisher",
      call: { kind: "out-of-step", reason: "the story branch is gone" },
    },
    "ledger: polisher ended out of step with the host",
  ],
])("says what became of %s", async (_, event, line) => {
  const stdout = await stdoutOf([event]);

  expect(stdout[0]).toBe(line);
});

test.each<[string, DrainFeatureEvent, string]>([
  [
    "the feature review, as it starts",
    {
      kind: "feature-review-started",
      featureReviewBranch: "feature-review/accounting",
    },
    "feature review: started on feature-review/accounting",
  ],
  [
    "the feature review, as it starts, with its earlier branch kept",
    {
      kind: "feature-review-started",
      featureReviewBranch: "feature-review/accounting",
      keptAs: "feature-review/accounting-attempt-1",
    },
    "feature review: started on feature-review/accounting (kept its earlier branch as feature-review/accounting-attempt-1)",
  ],
  [
    "the feature review, whose polish landed",
    {
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome: { kind: "landed" },
    },
    "feature review: landed on feature/accounting",
  ],
  [
    "the feature review, with nothing to land",
    {
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome: { kind: "nothing-to-land" },
    },
    "feature review: nothing to land",
  ],
  [
    "the feature review, which needs a human",
    {
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome: {
        kind: "needs-human",
        reason: "the full checks failed:\n  tests (exit 1)",
      },
    },
    "feature review: needs a human: the full checks failed: tests (exit 1) (see feature-review/accounting)",
  ],
])("says what became of %s", async (_, event, line) => {
  const stdout = await stdoutOf([event]);

  expect(stdout[0]).toBe(line);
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

  expect(stdout).toEqual([line, `Drain summary: ${DRAIN_SUMMARY}`, ""]);
});

test("ends a drain that ran to its end, whatever became of its stories, by naming the feature branch and the drain summary, and exits 0", async () => {
  const stdout: string[] = [];
  const stderr: string[] = [];

  const exitCode = await runCli(["run", "accounting"], {
    drainFeature: async () =>
      finished([{ kind: "needs-human", reason: REASON }], [TOTAL]),
    stdout: { write: (text) => stdout.push(text) },
    stderr: { write: (text) => stderr.push(text) },
  });

  expect({
    exitCode,
    last: stdout.join("").split("\n").slice(-3),
    stderr: stderr.join(""),
  }).toEqual({
    exitCode: 0,
    last: [
      "Accounting: 0 drained, 1 needs a human, 1 skipped, on feature/accounting",
      `Drain summary: ${DRAIN_SUMMARY}`,
      "",
    ],
    stderr: "",
  });
});

test("says why a drain stopped before its end, names no drain summary, and exits 1", async () => {
  const stdout: string[] = [];
  const stderr: string[] = [];

  const exitCode = await runCli(["run", "accounting"], {
    drainFeature: async (_, onEvent) => {
      onEvent({
        kind: "story-run-started",
        story: LEDGER,
        storyBranch: STORY_BRANCH,
      });
      throw new Error(
        "can't write the drain summary to summary.md: the disk is full",
      );
    },
    stdout: { write: (text) => stdout.push(text) },
    stderr: { write: (text) => stderr.push(text) },
  });

  expect({
    exitCode,
    stdout: stdout.join(""),
    stderr: stderr.join(""),
  }).toEqual({
    exitCode: 1,
    stdout: `ledger: started on ${STORY_BRANCH}\n`,
    stderr:
      "drain stopped: can't write the drain summary to summary.md: the disk is full\n",
  });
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
    drainSummary: DRAIN_SUMMARY,
  };
}
