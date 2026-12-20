import { expect, test } from "vitest";
import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../domain/agents/agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import type { Category } from "../../domain/review/category/category.ts";
import type { Check } from "../../domain/checks/check/check.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { Feature } from "../../domain/work/feature/feature.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import { LENSES } from "../../domain/agents/lens/constants/lenses.ts";
import type { Lens } from "../../domain/agents/lens/lens.ts";
import type { LensResult } from "../../domain/agents/lens-result/lens-result.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { StoryRun } from "../../domain/drains/story-run/story-run.ts";
import type { CompletedStep } from "../../domain/drains/story-run/types/completed-step.ts";
import type { Story } from "../../domain/work/story/story.ts";
import type { StoryStatus } from "../../domain/work/story/types/story-status.ts";
import type { Step } from "../../domain/drains/step/step.ts";
import { FakeAgentRunner } from "../contracts/agent-runner/fakes/fake-agent-runner.ts";
import { FakeConfigSource } from "../contracts/config-source/fakes/fake-config-source.ts";
import type { DrainSummaryWriter } from "../contracts/drain-summary-writer/drain-summary-writer.ts";
import { FakeDrainSummaryWriter } from "../contracts/drain-summary-writer/fakes/fake-drain-summary-writer.ts";
import { FakeGit } from "../contracts/git/fakes/fake-git.ts";
import { FakeLedger } from "../contracts/ledger/fakes/fake-ledger.ts";
import { FakeStoryRunRepository } from "../contracts/story-run-repository/fakes/fake-story-run-repository.ts";
import { FakeTracker } from "../contracts/tracker/fakes/fake-tracker.ts";
import { FEATURE_REVIEW_SANDBOX } from "../feature-review/constants/feature-review-sandbox.ts";
import { drainFeature } from "./drain-feature.ts";
import type { DrainFeatureEvent } from "./types/drain-feature-event.ts";

// A test.each table below uses these as the file loads.

/**
 * The lenses that review a story under the fake config's defaults: all but
 * UI/UX, which has no UI globs.
 */
const QUIET_LENSES = ["completeness", "conventions", "security"] as const;

/** Any commit's id. */
const anyCommit: unknown = expect.any(String);

/** A defect the security lens found, which triage routes to the polisher. */
const DEFECT = finding("security", 1, "defect");

test("says drain has no sandbox yet, with the feature's ready stories in drain order and no others", async () => {
  const tracker = new FakeTracker([
    feature([
      story(1, "report", "ready", ["ledger"]),
      story(2, "ledger", "ready"),
      story(3, "sketch", "draft"),
      story(4, "budget", "in-progress"),
      story(5, "setup", "drained"),
      story(6, "limits", "needs-human"),
    ]),
  ]);

  const git = new FakeGit();

  const result = await drain({ tracker, git });

  expect(git.tipOf("feature/accounting")).toBeUndefined();
  expect(result).toEqual({
    kind: "no-sandbox",
    feature: { slug: "accounting", title: "Accounting" },
    stories: [
      { id: "ledger", title: "Story ledger" },
      { id: "report", title: "Story report" },
    ],
  });
});

test("orders a ready story after the stories it depends on, whatever their status", async () => {
  const tracker = new FakeTracker([
    feature([
      story(1, "report", "ready", ["polish"]),
      story(2, "ledger", "drained"),
      story(3, "polish", "ready", ["ledger"]),
    ]),
  ]);

  const result = await drain({ tracker });

  expect(result).toMatchObject({
    kind: "no-sandbox",
    stories: [{ id: "polish" }, { id: "report" }],
  });
});

test("drains nothing, and says so, when the feature has no ready stories", async () => {
  const tracker = new FakeTracker([
    feature([story(1, "ledger", "drained"), story(2, "report", "draft")]),
  ]);

  const result = await drain({ tracker });

  expect(result).toEqual({
    kind: "nothing-ready",
    feature: { slug: "accounting", title: "Accounting" },
  });
});

test("passes on what stops the tracker reading the feature", async () => {
  const problems = [
    { source: "accounting/feature.md", reason: "has no title" },
    { source: "accounting/02-report.md", reason: "has no status" },
  ];
  const tracker = new FakeTracker([], { accounting: problems });

  const result = await drain({ tracker });

  expect(result).toEqual({ kind: "invalid", problems });
});

test.each([
  [
    "stories that share an id",
    [story(1, "ledger", "ready"), story(2, "ledger", "draft")],
    {
      source: "accounting/01-ledger.md, accounting/02-ledger.md",
      reason: 'share the id "ledger"',
    },
  ],
  [
    "stories that share a number",
    [story(3, "ledger", "ready"), story(3, "report", "ready")],
    {
      source: "accounting/03-ledger.md, accounting/03-report.md",
      reason: "share the number 3",
    },
  ],
  [
    "a dependency that names no story",
    [story(1, "report", "ready", ["ledgr"])],
    {
      source: "accounting/01-report.md",
      reason: 'depends on "ledgr", which is no story in this feature',
    },
  ],
  [
    "a story that depends on itself",
    [story(1, "ledger", "ready", ["ledger"])],
    { source: "accounting/01-ledger.md", reason: "depends on itself" },
  ],
  [
    "a cycle",
    [
      story(1, "ledger", "ready", ["report"]),
      story(2, "report", "ready", ["polish"]),
      story(3, "polish", "drained", ["ledger"]),
    ],
    {
      source:
        "accounting/01-ledger.md, accounting/02-report.md, accounting/03-polish.md",
      reason:
        "depend on each other in a cycle: ledger → report → polish → ledger",
    },
  ],
])("names the stories and the reason for %s", async (_, stories, problem) => {
  const tracker = new FakeTracker([feature(stories)]);

  const result = await drain({ tracker });

  expect(result).toEqual({ kind: "invalid", problems: [problem] });
});

/** A problem with the config, as a config source names it. */
const CONFIG_PROBLEM = {
  source: ".sandcastle-drain/config.yaml",
  reason:
    'steps.security.effort is "extreme", which isn\'t one of low, medium, high, xhigh, max',
};

test("stops before git, any status write or any sandbox, naming the config's problems, when the config can't be read", async () => {
  const ledger = story(1, "ledger", "ready");
  const tracker = new FakeTracker([feature([ledger])]);
  const git = new FakeGit();
  const agentRunner = ledgerDrains();

  const result = await drain({
    config: new FakeConfigSource({
      kind: "unreadable",
      problems: [CONFIG_PROBLEM],
    }),
    tracker,
    git,
    agentRunner,
  });

  expect(result).toEqual({ kind: "invalid", problems: [CONFIG_PROBLEM] });
  expect(git.tipOf("feature/accounting")).toBeUndefined();
  expect(tracker.statusOf(ledger.source)).toBe("ready");
  expect(agentRunner.calls).toEqual([]);
});

test.each([
  [
    "a feature the tracker can't read",
    new FakeTracker([], {
      accounting: [{ source: "accounting/feature.md", reason: "has no title" }],
    }),
    { source: "accounting/feature.md", reason: "has no title" },
  ],
  [
    "stories that can't be ordered",
    new FakeTracker([feature([story(1, "ledger", "ready", ["ledger"])])]),
    { source: "accounting/01-ledger.md", reason: "depends on itself" },
  ],
])(
  "names the config's problems ahead of those of %s",
  async (_, tracker, problem) => {
    const result = await drain({
      config: new FakeConfigSource({
        kind: "unreadable",
        problems: [CONFIG_PROBLEM],
      }),
      tracker,
    });

    expect(result).toEqual({
      kind: "invalid",
      problems: [CONFIG_PROBLEM, problem],
    });
  },
);

test("runs the implementer's agent call, and each of its result retries, with the implementer's step settings from the config, and reports them as the step starts", async () => {
  const settings: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "max",
    maxTurns: 40,
    maxBudgetUsd: 2.5,
    compactAt: 250_000,
  };
  const config = configWith({
    steps: { ...DEFAULT_STEPS, implementer: settings },
  });
  const agentRunner = runnerFor({
    ledger: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }),
      retries: [
        noResult({ kind: "missing" }),
        done("Recorded every agent call."),
      ],
    },
  });
  const events: DrainFeatureEvent[] = [];

  await drain({ config, agentRunner }, (event) => events.push(event));

  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "implemented" || call.kind === "retried"
        ? [call.settings]
        : [],
    ),
  ).toEqual([settings, settings, settings]);
  expect(
    events.filter(
      (event) => event.kind === "step-started" && event.step === "implementer",
    ),
  ).toEqual([
    {
      kind: "step-started",
      story: { id: "ledger", title: "Story ledger" },
      step: "implementer",
      settings,
    },
  ]);
});

test("creates the feature branch from main", async () => {
  const git = new FakeGit();
  const main = git.tipOf("main");

  const result = await drain({ git, agentRunner: ledgerDrains() });

  // The story branch was cut from the feature branch as the drain made it.
  expect(git.tipOf("story/accounting/ledger")).toBe(main);
  expect(result).toMatchObject({
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
  });
});

test("keeps the feature branch when it exists", async () => {
  const git = new FakeGit();
  const tip = git.commit("feature/accounting", { "ledger.txt": "1\n" });

  const result = await drain({ git, agentRunner: ledgerDrains() });

  // The story branch was cut from the feature branch as the drain found it.
  expect(git.tipOf("story/accounting/ledger")).toBe(tip);
  expect(result.kind).toBe("finished");
});

test("merges main into a feature branch that exists, and cuts the first story's branch from the merge", async () => {
  const git = new FakeGit();
  const featureTip = git.commit("feature/accounting", { "ledger.txt": "1\n" });
  const main = git.commit("main", { "setup.txt": "1\n" });

  await drain({ git, agentRunner: ledgerDrains() });

  const storyTip = git.tipOf("story/accounting/ledger") ?? "";
  expect(git.commitOf(storyTip)).toMatchObject({
    parents: [featureTip, main],
    message: "Merge branch 'main' into feature/accounting",
  });
});

test("stops before any story, naming the files, when main conflicts with the feature branch", async () => {
  const git = new FakeGit();
  const featureTip = git.commit("feature/accounting", {
    "ledger.txt": "Ours.\n",
  });
  git.commit("main", { "ledger.txt": "Theirs.\n" });
  const agentRunner = ledgerDrains();
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ git, agentRunner }, (event) =>
    events.push(event),
  );

  expect(result).toEqual({
    kind: "conflict",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    base: "main",
    files: ["ledger.txt"],
  });
  expect(git.tipOf("feature/accounting")).toBe(featureTip);
  expect(git.tipOf("story/accounting/ledger")).toBeUndefined();
  expect(agentRunner.calls).toEqual([]);
  expect(events).toEqual([]);
});

test("names main when there's no main to cut the feature branch from", async () => {
  const git = new FakeGit({ base: "trunk" });

  const result = await drain({ git, agentRunner: ledgerDrains() });

  expect(result).toEqual({
    kind: "invalid",
    problems: [
      {
        source: "main",
        reason: "there's no such branch to cut feature/accounting from",
      },
    ],
  });
});

test("refuses to start, saying why, while a worktree has the feature branch checked out", async () => {
  const git = new FakeGit();
  const featureTip = git.commit("feature/accounting", { "ledger.txt": "1\n" });
  git.checkOut("feature/accounting", "/work/accounting");
  const agentRunner = ledgerDrains();

  const result = await drain({ git, agentRunner });

  expect(result).toEqual({
    kind: "invalid",
    problems: [
      {
        source: "feature/accounting",
        reason:
          "is checked out in /work/accounting. drain moves the feature branch, so check out another branch there first",
      },
    ],
  });
  expect(git.tipOf("feature/accounting")).toBe(featureTip);
  expect(agentRunner.calls).toEqual([]);
});

test("names main when there's no main to merge into the feature branch", async () => {
  const git = new FakeGit({ base: "trunk" });
  git.commit("feature/accounting", { "ledger.txt": "1\n" });
  const agentRunner = ledgerDrains();

  const result = await drain({ git, agentRunner });

  expect(result).toEqual({
    kind: "invalid",
    problems: [
      {
        source: "main",
        reason: "there's no such branch to merge into feature/accounting",
      },
    ],
  });
  expect(agentRunner.calls).toEqual([]);
});

test("cuts each ready story's branch from the feature branch's tip, after the stories drained before it, and opens its sandbox on it, in drain order", async () => {
  const git = new FakeGit();
  const tip = git.commit("feature/accounting", { "ledger.txt": "1\n" });
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call.")),
    report: opens(done("Summed up a drain.")),
  });

  await drain({
    tracker: new FakeTracker([
      feature([
        story(1, "report", "ready", ["ledger"]),
        story(2, "ledger", "ready"),
      ]),
    ]),
    git,
    agentRunner,
  });

  expect(git.tipOf("story/accounting/ledger")).toBe(tip);
  const reportTip = git.tipOf("story/accounting/report") ?? "";
  expect(git.commitOf(reportTip)).toMatchObject({
    parents: [tip],
    squash: { story: "ledger" },
  });
  expect(agentRunner.calls.filter((call) => call.kind === "opened")).toEqual([
    { kind: "opened", story: "ledger", branch: "story/accounting/ledger" },
    { kind: "opened", story: "report", branch: "story/accounting/report" },
    {
      kind: "opened",
      story: FEATURE_REVIEW_SANDBOX,
      branch: "feature-review/accounting",
    },
  ]);
});

test("lands a drained story on the feature branch as one squash commit, and nothing of a story that needs a human", async () => {
  const git = new FakeGit();
  const main = git.tipOf("main");
  const agentRunner = runnerFor({
    ledger: opens(
      done("Recorded every agent call.", "feat(ledger): record calls"),
    ),
    report: opens(asks("Which currency should totals use?")),
  });

  await drain({
    tracker: new FakeTracker([
      feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
    ]),
    git,
    agentRunner,
  });

  const tip = git.tipOf("feature/accounting") ?? "";
  expect(git.commitOf(tip)).toMatchObject({
    parents: [main],
    squash: {
      story: "ledger",
      subject: "feat(ledger): record calls",
      summary: "Recorded every agent call.",
    },
  });
});

test("a story whose sandbox ended out of step with the host needs a human, and lands nothing", async () => {
  const git = new FakeGit();
  const tip = git.tipOf("main");
  const agentRunner = runnerFor({
    ledger: opens({
      kind: "out-of-step",
      reason:
        "the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
    }),
  });

  const result = await drain({ git, agentRunner });

  expect(git.tipOf("feature/accounting")).toBe(tip);
  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the implementer's work isn't all on the host: the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
        },
      },
    ],
  });
});

test("a story whose feature branch moved while it ran needs a human, and lands nothing", async () => {
  const git = new FakeGit();
  let moved: string | undefined;
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      moved = git.commit("feature/accounting", { "hotfix.txt": "1\n" });
    }),
  });

  const result = await drain({ git, agentRunner });

  expect(git.tipOf("feature/accounting")).toBe(moved);
  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason: "its work didn't land: feature/accounting moved while it ran",
        },
      },
    ],
  });
});

test("a story whose feature branch was checked out while it ran needs a human, who learns where", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      git.checkOut("feature/accounting", "/work/accounting");
    }),
  });

  const result = await drain({ git, agentRunner });

  expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "its work didn't land: feature/accounting is checked out in /work/accounting",
        },
      },
    ],
  });
});

test("a story whose implementer's agent call ended early needs a human, who learns why in its drain note, and the story that depends on it is skipped", async () => {
  const ledger = story(1, "ledger", "ready");
  const report = story(2, "report", "ready", ["ledger"]);
  const tracker = new FakeTracker([feature([ledger, report])]);
  const agentRunner = runnerFor({
    ledger: opens({ kind: "ended-early", terminalReason: "max_turns" }),
  });

  const result = await drain({ tracker, agentRunner });

  const reason =
    "the implementer's agent call ended early (max_turns): it reached its maxTurns limit";
  expect(result).toMatchObject({
    storyRuns: [
      { story: { id: "ledger" }, outcome: { kind: "needs-human", reason } },
    ],
    skipped: [{ story: { id: "report" } }],
  });
  expect(statusesOf(tracker, [ledger, report])).toEqual([
    "needs-human",
    "ready",
  ]);
  expect(tracker.notesOf(ledger.source)).toEqual([
    `Needs a human: ${reason} (see story/accounting/ledger)`,
  ]);
});

test("drains a story whose implementer is done, and carries on past one that needs a human", async () => {
  const agentRunner = runnerFor({
    ledger: opens(asks("Which currency should totals use?")),
    report: opens(done("Summed up a drain.")),
  });

  const result = await drain({
    tracker: new FakeTracker([
      feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
    ]),
    agentRunner,
  });

  expect(result).toEqual({
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    storyRuns: [
      {
        story: { id: "ledger", title: "Story ledger" },
        storyBranch: "story/accounting/ledger",
        outcome: {
          kind: "needs-human",
          reason: "the implementer asks: Which currency should totals use?",
        },
      },
      {
        story: { id: "report", title: "Story report" },
        storyBranch: "story/accounting/report",
        outcome: { kind: "drained", summary: "Summed up a drain." },
      },
    ],
    skipped: [],
    featureReview: quietFeatureReview().result,
    drainSummary: ".sandcastle-drain/runs/2026-12-14T103205Z/summary.md",
  });
});

test("sets a story in progress before its story run starts, then to how it ended, with a drain note that says why", async () => {
  const ledger = story(1, "ledger", "ready");
  const report = story(2, "report", "ready");
  const tracker = new FakeTracker([feature([ledger, report])]);
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call.")),
    report: opens(asks("Which currency should totals use?")),
  });
  const whenEachStarted: (StoryStatus | undefined)[][] = [];

  await drain({ tracker, agentRunner }, (event) => {
    if (event.kind === "story-run-started") {
      whenEachStarted.push(statusesOf(tracker, [ledger, report]));
    }
  });

  expect(whenEachStarted).toEqual([
    ["in-progress", "ready"],
    ["drained", "in-progress"],
  ]);
  expect(statusesOf(tracker, [ledger, report])).toEqual([
    "drained",
    "needs-human",
  ]);
  expect(tracker.notesOf(ledger.source)).toEqual([
    "Drained onto feature/accounting.",
  ]);
  expect(tracker.notesOf(report.source)).toEqual([
    "Needs a human: the implementer asks: Which currency should totals use? (see story/accounting/report)",
  ]);
});

test("skips a story that depends on one that needs a human in this drain, leaves it as it was, and carries on with the rest", async () => {
  const ledger = story(1, "ledger", "ready");
  const total = story(2, "total", "ready", ["ledger"]);
  const budget = story(3, "budget", "ready");
  const tracker = new FakeTracker([feature([ledger, total, budget])]);
  const agentRunner = runnerFor({
    ledger: opens(asks("Which currency should totals use?")),
    budget: opens(done("Set a budget per feature.")),
  });
  const git = new FakeGit();
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ tracker, git, agentRunner }, (event) =>
    events.push(event),
  );

  const waiting = {
    kind: "waiting",
    on: [
      { story: { id: "ledger", title: "Story ledger" }, status: "needs-human" },
    ],
  };
  expect(events.filter((event) => event.kind === "story-skipped")).toEqual([
    {
      kind: "story-skipped",
      story: { id: "total", title: "Story total" },
      reason: waiting,
    },
  ]);
  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [{ story: { id: "ledger" } }, { story: { id: "budget" } }],
    skipped: [
      { story: { id: "total", title: "Story total" }, reason: waiting },
    ],
  });
  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "opened" ? [call.story] : [],
    ),
  ).toEqual(["ledger", "budget", FEATURE_REVIEW_SANDBOX]);
  expect(git.tipOf("story/accounting/total")).toBeUndefined();
  expect(tracker.statusOf(total.source)).toBe("ready");
  expect(tracker.notesOf(total.source)).toEqual([]);
});

test("skips a story that waits through a dependency skipped earlier in the drain, naming only the story that holds both back", async () => {
  const ledger = story(1, "ledger", "ready");
  const report = story(2, "report", "ready", ["ledger"]);
  const total = story(3, "total", "ready", ["report"]);

  const result = await drain({
    tracker: new FakeTracker([feature([ledger, report, total])]),
    agentRunner: runnerFor({
      ledger: opens(asks("Which currency should totals use?")),
    }),
  });

  const onLedger = {
    kind: "waiting",
    on: [
      { story: { id: "ledger", title: "Story ledger" }, status: "needs-human" },
    ],
  };
  expect(result).toMatchObject({
    skipped: [
      { story: { id: "report" }, reason: onLedger },
      { story: { id: "total" }, reason: onLedger },
    ],
  });
});

test("skips every ready story already waiting when the drain starts, and still finishes", async () => {
  const total = story(3, "total", "ready", ["ledger", "budget"]);
  const tracker = new FakeTracker([
    feature([
      story(1, "ledger", "needs-human"),
      story(2, "budget", "draft"),
      total,
    ]),
  ]);
  const agentRunner = runnerFor({});
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ tracker, agentRunner }, (event) =>
    events.push(event),
  );

  const reason = {
    kind: "waiting",
    on: [
      { story: { id: "ledger", title: "Story ledger" }, status: "needs-human" },
      { story: { id: "budget", title: "Story budget" }, status: "draft" },
    ],
  };
  expect(events.map(({ kind }) => kind)).toEqual([
    "drain-started",
    "story-skipped",
  ]);
  expect(result).toEqual({
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    storyRuns: [],
    skipped: [{ story: { id: "total", title: "Story total" }, reason }],
    drainSummary: ".sandcastle-drain/runs/2026-12-14T103205Z/summary.md",
  });
  expect(agentRunner.calls).toEqual([]);
  expect(tracker.statusOf(total.source)).toBe("ready");
});

test("skips a story whose status changed during the drain, and its dependents wait on the status it changed to", async () => {
  const report = story(2, "report", "ready");
  const tracker = new FakeTracker([
    feature([
      story(1, "ledger", "ready"),
      report,
      story(3, "total", "ready", ["report"]),
    ]),
  ]);
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      tracker.setStatus(report.source, "draft");
    }),
  });

  const result = await drain({ tracker, agentRunner });

  expect(result).toMatchObject({
    skipped: [
      {
        story: { id: "report" },
        reason: { kind: "status-changed", status: "draft" },
      },
      {
        story: { id: "total" },
        reason: {
          kind: "waiting",
          on: [{ story: { id: "report" }, status: "draft" }],
        },
      },
    ],
  });
  expect(tracker.statusOf(report.source)).toBe("draft");
});

test("skips a story whose status can't be written, and its dependents wait on it, still ready", async () => {
  const report = story(2, "report", "ready");
  const tracker = new FakeTracker([
    feature([
      story(1, "ledger", "ready"),
      report,
      story(3, "total", "ready", ["report"]),
    ]),
  ]);
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      tracker.remove(report.source);
    }),
  });

  const result = await drain({ tracker, agentRunner });

  expect(result).toMatchObject({
    storyRuns: [{ story: { id: "ledger" } }],
    skipped: [
      {
        story: { id: "report" },
        reason: {
          kind: "status-unwritable",
          reason: "accounting/02-report.md: there's no such story",
        },
      },
      {
        story: { id: "total" },
        reason: {
          kind: "waiting",
          on: [{ story: { id: "report" }, status: "ready" }],
        },
      },
    ],
  });
});

test("says when a story's status wasn't set to how its run ended, and carries on", async () => {
  const ledger = story(1, "ledger", "ready");
  const tracker = new FakeTracker([
    feature([ledger, story(2, "report", "ready", ["ledger"])]),
  ]);
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      tracker.setStatus(ledger.source, "draft");
    }),
    report: opens(done("Summed up a drain.")),
  });
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ tracker, agentRunner }, (event) =>
    events.push(event),
  );

  expect(events.filter((event) => event.kind === "status-not-written")).toEqual(
    [
      {
        kind: "status-not-written",
        story: { id: "ledger", title: "Story ledger" },
        status: "drained",
        reason: "it changed to draft during the drain",
      },
    ],
  );
  expect(tracker.statusOf(ledger.source)).toBe("draft");
  expect(tracker.notesOf(ledger.source)).toEqual([]);
  // The ledger drained, so the report, which depends on it, ran.
  expect(result).toMatchObject({
    storyRuns: [
      { story: { id: "ledger" }, outcome: { kind: "drained" } },
      { story: { id: "report" }, outcome: { kind: "drained" } },
    ],
    skipped: [],
  });
});

test("keeps a story's earlier story branch as its first attempt, and starts the story on a fresh branch from the feature branch's tip", async () => {
  const git = new FakeGit();
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "1\n",
  });
  const main = git.tipOf("main");
  const agentRunner = ledgerDrains();

  const result = await drain({ git, agentRunner });

  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBe(earlier);
  expect(git.tipOf("story/accounting/ledger")).toBe(main);
  expect(agentRunner.calls[0]).toEqual({
    kind: "opened",
    story: "ledger",
    branch: "story/accounting/ledger",
  });
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test("keeps a story's earlier story branch as its next attempt when earlier attempts are kept already", async () => {
  const git = new FakeGit();
  const first = git.commit("story/accounting/ledger-attempt-1", {
    "ledger.txt": "1\n",
  });
  const second = git.commit("story/accounting/ledger", { "ledger.txt": "2\n" });

  await drain({ git, agentRunner: ledgerDrains() });

  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBe(first);
  expect(git.tipOf("story/accounting/ledger-attempt-2")).toBe(second);
});

test("a story whose earlier story branch is checked out needs a human, who learns where, and its branch is left as it was", async () => {
  const git = new FakeGit();
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "1\n",
  });
  git.checkOut("story/accounting/ledger", "/work/ledger");
  const agentRunner = ledgerDrains();

  const result = await drain({ git, agentRunner });

  expect(git.tipOf("story/accounting/ledger")).toBe(earlier);
  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBeUndefined();
  expect(agentRunner.calls).toEqual([]);
  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "its earlier story branch, story/accounting/ledger, is checked out in /work/ledger",
        },
      },
    ],
  });
});

test("a story whose sandbox doesn't open needs a human, who gets the reason", async () => {
  const agentRunner = runnerFor({
    ledger: {
      kind: "unavailable",
      reason: "story/accounting/ledger is checked out in another worktree",
    },
  });

  const result = await drain({ agentRunner });

  expect(agentRunner.calls).toEqual([]);
  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "its sandbox didn't open: story/accounting/ledger is checked out in another worktree",
        },
      },
    ],
  });
});

test("tells each implementer its feature, its story, and the summaries of the stories drained before it", async () => {
  const stories = [
    story(1, "ledger", "ready"),
    story(2, "budget", "ready"),
    story(3, "report", "ready"),
  ];
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call.")),
    budget: opens(asks("How large is a budget?")),
    report: opens(done("Summed up a drain.")),
  });

  await drain({ tracker: new FakeTracker([feature(stories)]), agentRunner });

  const inputs = agentRunner.calls.flatMap((call) =>
    call.kind === "implemented" ? [call.input] : [],
  );
  expect(inputs).toEqual([
    {
      feature: { title: "Accounting", description: "Keep count." },
      story: stories[0],
      drainedStories: [],
      fastChecks: [],
    },
    {
      feature: { title: "Accounting", description: "Keep count." },
      story: stories[1],
      drainedStories: [
        { title: "Story ledger", summary: "Recorded every agent call." },
      ],
      fastChecks: [],
    },
    {
      feature: { title: "Accounting", description: "Keep count." },
      story: stories[2],
      drainedStories: [
        { title: "Story ledger", summary: "Recorded every agent call." },
      ],
      fastChecks: [],
    },
  ]);
});

test("tells the implementer the config's fast checks, in order", async () => {
  const fast = [
    { name: "lint", command: "npm run lint" },
    { name: "unit-tests", command: "npm test -- --project unit" },
  ];
  const agentRunner = ledgerDrains();

  await drain({
    config: configWith({
      checks: { fast, full: [{ name: "tests", command: "npm test" }] },
    }),
    agentRunner,
  });

  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "implemented" ? [call.input.fastChecks] : [],
    ),
  ).toEqual([fast]);
});

test("tells each implementer the summaries of the stories drained in earlier drains, before this drain's", async () => {
  const git = new FakeGit();
  await landEarlier(git, "ledger", "Recorded every agent call.");
  // A story that drained, then left the tracker, is named by its id.
  await landEarlier(git, "audit", "Kept an audit trail.");
  const agentRunner = runnerFor({
    budget: opens(done("Set a budget per feature.")),
    report: opens(done("Summed up a drain.")),
  });
  const stories = [
    story(1, "ledger", "drained"),
    story(2, "budget", "ready"),
    story(3, "report", "ready"),
  ];

  await drain({
    tracker: new FakeTracker([feature(stories)]),
    git,
    agentRunner,
  });

  const told = agentRunner.calls.flatMap((call) =>
    call.kind === "implemented" ? [call.input.drainedStories] : [],
  );
  expect(told).toEqual([
    [
      { title: "Story ledger", summary: "Recorded every agent call." },
      { title: "audit", summary: "Kept an audit trail." },
    ],
    [
      { title: "Story ledger", summary: "Recorded every agent call." },
      { title: "audit", summary: "Kept an audit trail." },
      { title: "Story budget", summary: "Set a budget per feature." },
    ],
  ]);
});

test("runs the config's setup in a story's sandbox once, before its implementer, and reports how it went", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: { setup: { exitCode: 0, output: "added 12 packages\n" } },
    },
  });
  const events: DrainFeatureEvent[] = [];

  await drain(
    { config: configWith({ setup: "npm ci" }), agentRunner },
    (event) => events.push(event),
  );

  expect(
    agentRunner.calls
      .map(({ kind }) => kind)
      .filter((kind) => kind !== "check-ran"),
  ).toEqual([
    "opened",
    "setup-ran",
    "implemented",
    ...quietReview("ledger", 3).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(agentRunner.calls[1]).toEqual({
    kind: "setup-ran",
    story: "ledger",
    command: "npm ci",
  });
  expect(events.filter(({ kind }) => kind === "setup-ended")).toEqual([
    {
      kind: "setup-ended",
      story: { id: "ledger", title: "Story ledger" },
      run: {
        command: "npm ci",
        startedAt: "2026-12-14T10:32:07.000Z",
        durationMs: 1_000,
        outcome: { kind: "passed" },
        output: "added 12 packages\n",
        log: "ledger/setup.log",
      },
    },
  ]);
});

test("runs no setup when the config sets none", async () => {
  const agentRunner = ledgerDrains();
  const events: DrainFeatureEvent[] = [];

  await drain({ agentRunner }, (event) => events.push(event));

  expect(agentRunner.calls.map(({ kind }) => kind)).not.toContain("setup-ran");
  expect(events.map(({ kind }) => kind)).not.toContain("setup-ended");
});

test.each([
  [
    "the last lines of its output",
    "npm ERR! code ENOENT\n\nnpm ERR! syscall open\n  \n",
    "its setup failed (exit 254): npm ERR! code ENOENT npm ERR! syscall open",
  ],
  [
    "the last 300 characters of its output, cut",
    `${"a".repeat(400)}\n${"b".repeat(100)}\n`,
    `its setup failed (exit 254): …${"a".repeat(198)} ${"b".repeat(100)}`,
  ],
  ["no output", "", "its setup failed (exit 254), with no output"],
])(
  "a story whose setup fails needs a human, who gets its exit code and %s; its implementer never runs, its sandbox closes, and its story run has no step",
  async (_, output, reason) => {
    const agentRunner = runnerFor({
      ledger: {
        ...opens(done("Recorded every agent call.")),
        checks: { setup: { exitCode: 254, output } },
      },
    });
    const storyRuns = new FakeStoryRunRepository();

    const result = await drain({
      config: configWith({ setup: "npm ci" }),
      agentRunner,
      storyRuns,
    });

    expect(result).toMatchObject({
      kind: "finished",
      storyRuns: [{ outcome: { kind: "needs-human", reason } }],
    });
    expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
      "opened",
      "setup-ran",
      "closed",
    ]);
    expect(storyRuns.saves.map(({ steps }) => steps)).toEqual([[], []]);
  },
);

test("runs no full check when the implementer isn't done", async () => {
  const agentRunner = runnerFor({
    ledger: opens(asks("Which file should the ledger go in?")),
  });

  await drain({ agentRunner });

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "closed",
  ]);
});

test("runs every full check, in the config's order, after an implementer that's done, and drains the story without the fixer when they pass", async () => {
  const agentRunner = ledgerDrains();

  const result = await drain({
    config: configWith({ checks: { fast: [LINT], full: [TYPES, TESTS] } }),
    agentRunner,
  });

  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full types",
    "full tests",
    ...quietReview("ledger", 4).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test("reviews a story whose full checks pass with each lens that applies, in the config's order, each with its step settings, telling it the story, its changes and the latest full check runs", async () => {
  const security: StepSettings = {
    model: "claude-opus-5-5",
    effort: "max",
    maxTurns: 80,
    compactAt: 200_000,
  };
  const git = new FakeGit();
  const commits: { base?: string | undefined; head?: string } = {};
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      commits.base = git.tipOf("feature/accounting");
      commits.head = git.commit("story/accounting/ledger", {
        "ledger.txt": "one line\n",
      });
    }),
  });

  const result = await drain({
    config: configWith({
      lenses: ["security", "completeness"],
      steps: {
        ...DEFAULT_STEPS,
        lenses: { ...DEFAULT_STEPS.lenses, security },
      },
    }),
    git,
    agentRunner,
  });

  const input = {
    story: story(1, "ledger", "ready"),
    round: 1,
    changes: {
      base: commits.base,
      head: commits.head,
      files: [
        {
          kind: "text",
          path: "ledger.txt",
          added: 1,
          deleted: 0,
          diff: "diff --git a/ledger.txt b/ledger.txt\n--- /dev/null\n+++ b/ledger.txt\n+one line\n",
        },
      ],
    },
    fullChecks: [
      {
        check: TESTS,
        tier: "full",
        startedAt: "2026-12-14T10:32:07.000Z",
        durationMs: 1_000,
        outcome: { kind: "passed" },
        output: "",
        log: "ledger/2-full-tests.log",
      },
    ],
    numberFrom: 1,
    earlier: [],
  };
  expect(
    agentRunner.calls.slice(3).filter((call) => call.story === "ledger"),
  ).toEqual([
    {
      kind: "lens-copies-added",
      story: "ledger",
      lenses: ["security", "completeness"],
    },
    {
      kind: "lens-ran",
      story: "ledger",
      lens: "security",
      input,
      settings: security,
    },
    {
      kind: "lens-ran",
      story: "ledger",
      lens: "completeness",
      input,
      settings: DEFAULT_STEPS.lenses.completeness,
    },
    { kind: "lens-copies-removed", story: "ledger" },
    { kind: "closed", story: "ledger" },
  ]);
  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test.each([
  {
    changed: "src/ui/button.tsx",
    lenses: LENSES,
    notApplicable: [],
  },
  {
    changed: "ledger.txt",
    lenses: QUIET_LENSES,
    notApplicable: [{ lens: "ui-ux", because: "no-ui-file-changed" }],
  },
])(
  "reviews a story that changed $changed with the UI/UX lens only when a changed file matches one of the UI globs, and says which lenses don't apply",
  async ({ changed, lenses, notApplicable }) => {
    const git = new FakeGit();
    const agentRunner = runnerFor({
      ledger: opens(done("Recorded every agent call."), () => {
        git.commit("story/accounting/ledger", { [changed]: "1\n" });
      }),
    });
    const events: DrainFeatureEvent[] = [];

    await drain(
      { config: configWith({ uiFiles: ["src/ui/**"] }), git, agentRunner },
      (event) => events.push(event),
    );

    expect({
      added: agentRunner.calls.find(({ kind }) => kind === "lens-copies-added"),
      started: events.find(({ kind }) => kind === "review-round-started"),
    }).toEqual({
      added: { kind: "lens-copies-added", story: "ledger", lenses },
      started: {
        kind: "review-round-started",
        story: { id: "ledger", title: "Story ledger" },
        round: 1,
        lenses,
        notApplicable,
      },
    });
  },
);

test("drains a story whose lenses report only findings that triage defers or drops, and saves its review round with each finding where triage routed it", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  let head: string | undefined;
  // README.md is no file the story changed.
  const design = finding("completeness", 1, "design", { file: "README.md" });
  const suggestion = finding("completeness", 2, "suggestion");
  const performance = finding("conventions", 1, "performance");
  const unproven = finding("conventions", 2, "convention", { proven: false });
  const accessibility = finding("security", 1, "accessibility");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), () => {
        head = git.commit("story/accounting/ledger", {
          "ledger.txt": "one line\n",
        });
      }),
      lenses: {
        completeness: [found(design, suggestion)],
        conventions: [found(performance, unproven)],
        security: [found(accessibility)],
      },
    },
  });

  const result = await drain({ git, agentRunner, storyRuns });

  expect(storyRuns.saves.at(-1)?.steps.at(-1)).toStrictEqual({
    step: "review-round",
    round: 1,
    head,
    sandboxHead: "sandbox-head-ledger-1",
    lenses: [
      {
        lens: "completeness",
        outcome: found(design, suggestion),
        session: "lens-session-ledger-completeness",
      },
      {
        lens: "conventions",
        outcome: found(performance, unproven),
        session: "lens-session-ledger-conventions",
      },
      {
        lens: "security",
        outcome: found(accessibility),
        session: "lens-session-ledger-security",
      },
    ],
    polisher: [],
    deferred: [design, performance, accessibility],
    dropped: [
      { finding: suggestion, because: "suggestion" },
      { finding: unproven, because: "no-evidence" },
    ],
    reopened: [],
  });
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test.each<[Category, string]>([
  ["acceptance gap", "README.md"],
  ["defect", "README.md"],
  ["security", "README.md"],
  ["convention", "README.md"],
  ["test gap", "README.md"],
  ["design", "ledger.txt"],
])(
  "polishes a finding of category %s in %s that its review round routes to the polisher, runs the fix loop again, re-reviews what the polish changed, and drains the story with the polish's commit",
  async (category, file) => {
    const git = new FakeGit();
    const routed = finding("security", 1, category, { file });
    const agentRunner = runnerFor({
      ledger: {
        ...opens(done("Recorded every agent call."), commitsEach(git)),
        lenses: { security: [found(routed)] },
        polisher: [polished([fixedIt(routed)])],
      },
    });

    const result = await drain({ git, agentRunner });

    expect(agentRunner.calls.map(callName)).toEqual([
      "opened",
      "implemented",
      "full tests",
      "lens-copies-added",
      ...QUIET_LENSES.map(() => "lens-ran"),
      "lens-copies-removed",
      "polished",
      "full tests",
      // The re-review: conventions, and security, whose finding the polisher
      // got. It routes nothing.
      "lens-copies-added",
      "lens-ran",
      "lens-ran",
      "lens-copies-removed",
      "closed",
      ...quietFeatureReview().calls,
    ]);
    expect(result).toMatchObject({
      storyRuns: [{ outcome: { kind: "drained" } }],
    });
    expect(
      git.commitOf(git.tipOf("feature/accounting") ?? "")?.files,
    ).toMatchObject({ "ledger.txt": "1\n", "polished.txt": "2\n" });
  },
);

test("tells the polisher the findings routed to it, in the config's order of the lenses, with the story, the changes its lenses reviewed, the fast checks and its step settings", async () => {
  const polisher: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "medium",
    maxTurns: 50,
    compactAt: 180_000,
  };
  const git = new FakeGit();
  const gap = finding("completeness", 1, "acceptance gap");
  const injection = finding("security", 1, "security");
  const defect = finding("security", 2, "defect");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: {
        completeness: [found(gap)],
        security: [found(injection, defect)],
      },
      polisher: [
        polished([fixedIt(gap), fixedIt(injection), declinedIt(defect)]),
      ],
    },
  });

  await drain({
    config: configWith({
      checks: { fast: [LINT, TYPES], full: [TESTS] },
      steps: { ...DEFAULT_STEPS, polisher },
    }),
    git,
    agentRunner,
  });

  const reviewed = agentRunner.calls.find((call) => call.kind === "lens-ran");
  expect(agentRunner.calls.find(({ kind }) => kind === "polished")).toEqual({
    kind: "polished",
    story: "ledger",
    input: {
      story: story(1, "ledger", "ready"),
      findings: [gap, injection, defect],
      changes: reviewed?.kind === "lens-ran" && reviewed.input.changes,
      fastChecks: [LINT, TYPES],
    },
    settings: polisher,
  });
});

test("a story whose full checks fail after its polish, and fail the same way after the fixer, needs a human, and lands nothing", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      checks: {
        checks: {
          tests: [
            PASSING,
            failing(1, "FAIL ledger.test.ts\n"),
            failing(1, "FAIL ledger.test.ts\n"),
          ],
        },
      },
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
      fixer: [FIXED],
    },
  });

  const result = await drain({ git, agentRunner });

  expect(agentRunner.calls.map(callName).slice(-6)).toEqual([
    "lens-copies-removed",
    "polished",
    "full tests",
    "fixed",
    "full tests",
    "closed",
  ]);
  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the fixer's run 1 left the full checks failing the same way: tests",
        },
      },
    ],
  });
  expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
});

test("starts a fresh fix loop after the polish: a new fixer session, with its own 5 runs, and its full checks' rounds from 0", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          tests: [
            failing(1, "FAIL one\n"),
            PASSING,
            failing(1, "FAIL two\n"),
            PASSING,
          ],
        },
      },
      fixer: [fixerCall(3, FIXED, "fixer-session-1"), FIXED],
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
    },
  });
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ agentRunner, storyRuns }, (event) =>
    events.push(event),
  );

  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full tests",
    "fixed",
    "full tests",
    "lens-copies-added",
    ...QUIET_LENSES.map(() => "lens-ran"),
    "lens-copies-removed",
    "polished",
    "full tests",
    "fixed",
    "full tests",
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "fixed"
        ? [call.input.failing.map(({ output }) => output)]
        : [],
    ),
  ).toEqual([["FAIL one\n"], ["FAIL two\n"]]);
  expect(
    events.flatMap((event) =>
      event.kind === "step-started" && event.step === "fixer"
        ? [event.run]
        : [],
    ),
  ).toEqual([
    { number: 1, of: 5 },
    { number: 1, of: 5 },
  ]);
  expect(
    storyRuns.saves
      .at(-1)
      ?.steps.map((step) =>
        "round" in step ? `${step.step} ${step.round}` : step.step,
      ),
  ).toEqual([
    "implementer",
    "full-checks 0",
    "fixer 1",
    "full-checks 1",
    "review-round 1",
    "polisher 1",
    "full-checks 0",
    "fixer 1",
    "full-checks 1",
  ]);
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test.each<{
  name: string;
  calls: readonly AgentCallOutcome<PolisherResult>[];
  reason: string;
}>([
  {
    name: "failed",
    calls: [{ kind: "failed", reason: "claude-code exited with code 1" }],
    reason: "the polisher's agent call failed: claude-code exited with code 1",
  },
  {
    name: "ended early",
    calls: [{ kind: "ended-early", terminalReason: "max_turns" }],
    reason:
      "the polisher's agent call ended early (max_turns): it reached its maxTurns limit",
  },
  {
    name: "ended out of step",
    calls: [
      {
        kind: "out-of-step",
        reason: "the sandbox's branch is gone from the host",
      },
    ],
    reason:
      "the polisher's work isn't all on the host: the sandbox's branch is gone from the host",
  },
  {
    name: "gave no valid result after its 2 result retries",
    calls: [polisherNoResult(), polisherNoResult(), polisherNoResult()],
    reason: "the polisher's reply has no <polisher-result> block",
  },
  {
    name: "said it fixed a finding with no commit",
    calls: [polished([fixedIt(DEFECT)], 0)],
    reason:
      "the polisher said it fixed 1 finding, but no commit reached its branch",
  },
])(
  "a story whose polisher $name needs a human, runs no check after it, and lands nothing",
  async ({ calls, reason }) => {
    const git = new FakeGit();
    const agentRunner = runnerFor({
      ledger: {
        ...opens(done("Recorded every agent call."), commitsEach(git)),
        lenses: { security: [found(DEFECT)] },
        polisher: calls,
      },
    });

    const result = await drain({ git, agentRunner });

    const kinds = agentRunner.calls.map(callName);
    expect(kinds.slice(kinds.indexOf("polished"))).toEqual([
      "polished",
      ...calls.slice(1).map(() => "polisher-retried"),
      "closed",
    ]);
    expect(result).toMatchObject({
      storyRuns: [{ outcome: { kind: "needs-human", reason } }],
    });
    expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
  },
);

test("retries the polisher's missing result in its session, with the routed findings and the polisher's step settings, and counts the commits of every agent call", async () => {
  const noCommitAtFirst: AgentCallOutcome<PolisherResult> = {
    ...polisherNoResult(),
    commits: 1,
  };
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: { security: [found(DEFECT)] },
      polisher: [noCommitAtFirst, polished([fixedIt(DEFECT)], 0)],
    },
  });
  const storyRuns = new FakeStoryRunRepository();

  const result = await drain({ agentRunner, storyRuns });

  expect(
    agentRunner.calls.find(({ kind }) => kind === "polisher-retried"),
  ).toEqual({
    kind: "polisher-retried",
    story: "ledger",
    findings: [DEFECT],
    retry: {
      session: "polisher-session-ledger",
      problem: { kind: "missing" },
      retriesLeft: 1,
    },
    settings: DEFAULT_STEPS.polisher,
  });
  expect(
    storyRuns.saves.at(-1)?.steps.find((step) => step.step === "polisher")
      ?.outcome,
  ).toEqual(polished([fixedIt(DEFECT)], 1));
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test("saves the polisher's step with its declined findings and the session of its last call, whatever it came to, before the fix loop's first round", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const declined = finding("conventions", 1, "convention");
  const call = polished([declinedIt(declined), fixedIt(DEFECT)]);
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: { conventions: [found(declined)], security: [found(DEFECT)] },
      polisher: [call],
    },
  });

  await drain({ agentRunner, storyRuns });

  const steps = storyRuns.saves.at(-1)?.steps ?? [];
  expect(
    steps.slice(steps.findIndex(({ step }) => step === "polisher")),
  ).toStrictEqual([
    {
      step: "polisher",
      round: 1,
      outcome: call,
      session: "polisher-session-ledger",
      declined: [
        { finding: declined, reason: "conventions-1 would add scope." },
      ],
    },
    { ...TESTS_PASS, round: 0 },
  ]);
});

test("saves the declined findings of a polisher whose story needs a human", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const declined = finding("conventions", 1, "convention");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: { conventions: [found(declined)], security: [found(DEFECT)] },
      polisher: [polished([declinedIt(declined), fixedIt(DEFECT)], 0)],
    },
  });

  await drain({ agentRunner, storyRuns });

  const last = storyRuns.saves.at(-1);
  expect({
    polisher: last?.steps.at(-1),
    outcome: last?.outcome?.kind,
  }).toMatchObject({
    polisher: {
      step: "polisher",
      declined: [
        { finding: declined, reason: "conventions-1 would add scope." },
      ],
    },
    outcome: "needs-human",
  });
});

test("reports the polisher's step as it starts and ends, and each of its agent calls, with its step settings, and records a line in the ledger for each", async () => {
  const ledger = new FakeLedger();
  const call = polished([fixedIt(DEFECT)]);
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: { security: [found(DEFECT)] },
      polisher: [call],
    },
  });
  const events: DrainFeatureEvent[] = [];

  await drain({ agentRunner, ledger }, (event) => events.push(event));

  const heading = { id: "ledger", title: "Story ledger" };
  const ran: unknown = expect.objectContaining({
    outcome: call,
    transcript: "ledger/6-polisher.transcript.jsonl",
  });
  expect(events.filter(isPolisherEvent)).toEqual([
    {
      kind: "step-started",
      story: heading,
      step: "polisher",
      settings: DEFAULT_STEPS.polisher,
    },
    {
      kind: "agent-call-ended",
      story: heading,
      step: "polisher",
      settings: DEFAULT_STEPS.polisher,
      call: ran,
    },
    { kind: "step-ended", story: heading, step: "polisher", call },
  ]);
  expect(events.findIndex(isPolisherEvent)).toBeGreaterThan(
    events.findIndex(({ kind }) => kind === "review-round-ended"),
  );
  expect(
    ledger.lines.flatMap((line) =>
      line.kind === "agent-call" && line.step === "polisher"
        ? [[line.model, line.effort, line.transcript, line.outcome]]
        : [],
    ),
  ).toEqual([
    [
      DEFAULT_STEPS.polisher.model,
      DEFAULT_STEPS.polisher.effort,
      "ledger/6-polisher.transcript.jsonl",
      "returned",
    ],
  ]);
});

test("re-reviews what the polish changed, each lens in a new agent call told its round, the changes since the commit the previous round reviewed, its earlier findings with the polisher's dispositions, and its first number", async () => {
  const git = new FakeGit();
  const gap = finding("completeness", 1, "acceptance gap");
  const suggestion = finding("completeness", 2, "suggestion");
  const injection = finding("security", 1, "security");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: {
        completeness: [found(gap, suggestion)],
        security: [found(injection)],
      },
      polisher: [polished([fixedIt(gap), declinedIt(injection)])],
    },
  });

  const result = await drain({ git, agentRunner });

  const told = (lens: Lens, numberFrom: number, earlier: unknown) => ({
    kind: "lens-ran",
    story: "ledger",
    lens,
    input: {
      story: story(1, "ledger", "ready"),
      round: 2,
      // The polish's changes, from the commit the lens copies of round 1
      // were cut from.
      changes: {
        base: "sandbox-head-ledger-1",
        head: git.tipOf("story/accounting/ledger"),
        files: [
          {
            kind: "text",
            path: "polished.txt",
            added: 1,
            deleted: 0,
            diff: "diff --git a/polished.txt b/polished.txt\n--- /dev/null\n+++ b/polished.txt\n+2\n",
          },
        ],
      },
      // The fix loop's run after the polish.
      fullChecks: [
        {
          check: TESTS,
          tier: "full",
          startedAt: "2026-12-14T10:32:07.000Z",
          durationMs: 1_000,
          outcome: { kind: "passed" },
          output: "",
          log: "ledger/7-full-tests.log",
        },
      ],
      numberFrom,
      earlier,
    },
    settings: DEFAULT_STEPS.lenses[lens],
  });
  const lensCalls = agentRunner.calls.filter(
    (call) => call.kind.startsWith("lens-") && call.story === "ledger",
  );
  expect(lensCalls.slice(lensCalls.length / 2)).toEqual([
    {
      kind: "lens-copies-added",
      story: "ledger",
      lenses: ["completeness", "conventions", "security"],
    },
    told("completeness", 3, [{ finding: gap, disposition: fixedIt(gap) }]),
    told("conventions", 1, []),
    told("security", 2, [
      { finding: injection, disposition: declinedIt(injection) },
    ]),
    { kind: "lens-copies-removed", story: "ledger" },
  ]);
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test("re-runs conventions, security and each lens the polisher got a finding of, and leaves out every other lens of the config, UI/UX included", async () => {
  const git = new FakeGit();
  const gap = finding("completeness", 1, "acceptance gap");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), (step) => {
        if (step === "implementer") {
          git.commit("story/accounting/ledger", {
            "ledger.txt": "1\n",
            "src/ui/ledger.tsx": "<Ledger />\n",
          });
        }
        if (step === "polisher") {
          git.commit("story/accounting/ledger", { "polished.txt": "1\n" });
        }
      }),
      lenses: { completeness: [found(gap)] },
      polisher: [polished([fixedIt(gap)])],
    },
  });
  const events: DrainFeatureEvent[] = [];

  await drain(
    { config: configWith({ uiFiles: ["src/ui/**"] }), git, agentRunner },
    (event) => events.push(event),
  );

  const heading = { id: "ledger", title: "Story ledger" };
  expect(
    events.filter(
      (event) => event.kind === "review-round-started" && event.story !== null,
    ),
  ).toEqual([
    {
      kind: "review-round-started",
      story: heading,
      round: 1,
      lenses: LENSES,
      notApplicable: [],
    },
    {
      kind: "review-round-started",
      story: heading,
      round: 2,
      lenses: ["completeness", "conventions", "security"],
      notApplicable: [{ lens: "ui-ux", because: "nothing-routed" }],
    },
  ]);
});

test("drains a story whose re-review sends the polisher nothing, after one polish", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  const unproven = finding("security", 2, "defect", { proven: false });
  const slow = finding("conventions", 1, "performance");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: {
        conventions: [found(), found(slow)],
        security: [found(DEFECT), found(unproven)],
      },
      polisher: [polished([fixedIt(DEFECT)])],
    },
  });

  const result = await drain({ git, agentRunner, storyRuns });

  expect(
    agentRunner.calls.filter(({ kind }) => kind === "polished"),
  ).toHaveLength(1);
  expect(storyRuns.saves.at(-1)?.steps.at(-1)).toMatchObject({
    step: "review-round",
    round: 2,
    polisher: [],
    deferred: [slow],
    dropped: [{ finding: unproven, because: "no-evidence" }],
    reopened: [],
  });
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test("re-reviews a story at most twice: the third round's findings are polished and checked, but not reviewed again", async () => {
  const git = new FakeGit();
  const defects = [1, 2, 3].map((n) => finding("security", n, "defect"));
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: { security: defects.map((defect) => found(defect)) },
      polisher: defects.map((defect) => polished([fixedIt(defect)])),
    },
  });

  const result = await drain({ git, agentRunner });

  const reReview = [
    "lens-copies-added",
    "lens-ran",
    "lens-ran",
    "lens-copies-removed",
    "polished",
    "full tests",
  ];
  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full tests",
    "lens-copies-added",
    ...QUIET_LENSES.map(() => "lens-ran"),
    "lens-copies-removed",
    "polished",
    "full tests",
    ...reReview,
    ...reReview,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
  expect(
    git.commitOf(git.tipOf("feature/accounting") ?? "")?.files,
  ).toMatchObject({ "polished.txt": "4\n" });
});

test("runs no re-review when nothing changed since the previous round: the polisher declined everything, with no commit, and the fix loop changed nothing", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), (step) => {
        if (step === "implementer") {
          git.commit("story/accounting/ledger", { "ledger.txt": "1\n" });
        }
      }),
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([declinedIt(DEFECT)], 0)],
    },
  });
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ git, agentRunner, storyRuns }, (event) =>
    events.push(event),
  );

  expect({
    copies: agentRunner.calls.filter(
      (call) => call.kind === "lens-copies-added" && call.story === "ledger",
    ).length,
    rounds: events.filter(
      (event) =>
        event.kind.startsWith("review-round") &&
        "story" in event &&
        event.story !== null,
    ).length,
    saved: storyRuns.saves
      .at(-1)
      ?.steps.filter(({ step }) => step === "review-round").length,
    outcome: result.kind === "finished" && result.storyRuns[0]?.outcome.kind,
  }).toEqual({ copies: 1, rounds: 2, saved: 1, outcome: "drained" });
});

test("reopens a finding the polisher said it fixed that its lens reports unresolved, and sends it to the next polish under its id, but not one it declined", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  const naming = finding("conventions", 1, "convention");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: {
        conventions: [found(naming), unresolved("conventions-1")],
        security: [found(DEFECT), unresolved("security-1")],
      },
      polisher: [
        polished([declinedIt(naming), fixedIt(DEFECT)]),
        polished([fixedIt(DEFECT)]),
      ],
    },
  });
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ git, agentRunner, storyRuns }, (event) =>
    events.push(event),
  );

  const rounds = storyRuns.saves
    .at(-1)
    ?.steps.filter(({ step }) => step === "review-round");
  expect(rounds?.[1]).toMatchObject({
    round: 2,
    polisher: [],
    deferred: [],
    dropped: [],
    reopened: [DEFECT],
  });
  expect(
    events.filter(({ kind }) => kind === "review-round-ended")[1],
  ).toMatchObject({ round: 2, reopened: [DEFECT] });
  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "polished" ? [call.input.findings] : [],
    ),
  ).toEqual([[naming, DEFECT], [DEFECT]]);
  expect(result).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
});

test("numbers a lens's findings in each re-review on from every finding it returned in earlier rounds, triaged anywhere, but not its reopened ones", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: {
        security: [
          found(
            finding("security", 1, "defect"),
            finding("security", 2, "suggestion"),
          ),
          {
            kind: "returned",
            result: {
              findings: [finding("security", 3, "defect")],
              previous: [{ id: "security-1", resolved: false }],
            },
            commits: 0,
          },
        ],
      },
      polisher: [
        polished([fixedIt(finding("security", 1, "defect"))]),
        polished([
          fixedIt(finding("security", 3, "defect")),
          fixedIt(finding("security", 1, "defect")),
        ]),
      ],
    },
  });

  await drain({ git, agentRunner });

  const numbers = (lens: Lens) =>
    agentRunner.calls.flatMap((call) =>
      call.kind === "lens-ran" && call.story === "ledger" && call.lens === lens
        ? [call.input.numberFrom]
        : [],
    );
  expect({
    security: numbers("security"),
    conventions: numbers("conventions"),
  }).toEqual({ security: [1, 3, 4], conventions: [1, 1, 1] });
});

test("in a re-review, tells the polisher the story's whole changes, and routes it a design finding in a file the story changed before the round", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  // ledger.txt changed in the implementer's commit, before round 2.
  const design = finding("security", 2, "design", { file: "ledger.txt" });
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: { security: [found(DEFECT), found(design)] },
      polisher: [polished([fixedIt(DEFECT)]), polished([fixedIt(design)])],
    },
  });

  await drain({ git, agentRunner, storyRuns });

  const polishes = agentRunner.calls.flatMap((call) =>
    call.kind === "polished" ? [call.input] : [],
  );
  const reReviewed = agentRunner.calls.flatMap((call) =>
    call.kind === "lens-ran" && call.input.round === 2 ? [call.input] : [],
  );
  expect({
    findings: polishes[1]?.findings,
    files: polishes[1]?.changes.files.map(({ path }) => path),
    head: polishes[1]?.changes.head,
    reviewed: reReviewed[0]?.changes.files.map(({ path }) => path),
  }).toEqual({
    findings: [design],
    files: ["ledger.txt", "polished.txt"],
    head: reReviewed[0]?.changes.head,
    reviewed: ["polished.txt"],
  });
  expect(
    storyRuns.saves
      .at(-1)
      ?.steps.filter(({ step }) => step === "review-round")[1],
  ).toMatchObject({ round: 2, polisher: [design], deferred: [] });
});

test("saves each step of a re-reviewed story in order, each review round with the story branch's tip it reviewed and the sandbox's commit its copies were cut from", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  const tips: string[] = [];
  const commits = commitsEach(git);
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), () => {
        commits();
        tips.push(git.tipOf("story/accounting/ledger") ?? "");
      }),
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
    },
  });

  await drain({ git, agentRunner, storyRuns });

  const steps = storyRuns.saves.at(-1)?.steps ?? [];
  expect(
    steps.map((step) =>
      "round" in step ? `${step.step} ${step.round}` : step.step,
    ),
  ).toEqual([
    "implementer",
    "full-checks 0",
    "review-round 1",
    "polisher 1",
    "full-checks 0",
    "review-round 2",
  ]);
  expect(
    steps.flatMap((step) =>
      step.step === "review-round" ? [[step.head, step.sandboxHead]] : [],
    ),
  ).toEqual([
    [tips[0], "sandbox-head-ledger-1"],
    [tips[1], "sandbox-head-ledger-2"],
  ]);
});

test("a story whose lens has a problem in a re-review needs a human, and lands nothing", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: {
        security: [
          found(DEFECT),
          { kind: "failed", reason: "claude-code exited with code 1" },
        ],
      },
      polisher: [polished([fixedIt(DEFECT)])],
    },
  });

  const result = await drain({ git, agentRunner });

  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the security lens's agent call failed: claude-code exited with code 1",
        },
      },
    ],
  });
  expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
});

test.each<{
  name: string;
  calls: readonly AgentCallOutcome<LensResult>[];
  reason: string;
}>([
  {
    name: "failed",
    calls: [{ kind: "failed", reason: "claude-code exited with code 1" }],
    reason:
      "the security lens's agent call failed: claude-code exited with code 1",
  },
  {
    name: "ended early",
    calls: [{ kind: "ended-early", terminalReason: "max_turns" }],
    reason:
      "the security lens's agent call ended early (max_turns): it reached its maxTurns limit",
  },
  {
    name: "left its branch out of step",
    calls: [
      {
        kind: "out-of-step",
        reason: "it changed the sandbox's clone: sneaky.txt",
      },
    ],
    reason:
      "the security lens left its branch out of step: it changed the sandbox's clone: sneaky.txt",
  },
  {
    name: "gave no valid result after its 2 result retries",
    calls: [lensNoResult(), lensNoResult(), lensNoResult()],
    reason: "the security lens's reply has no <lens-result> block",
  },
])(
  "a story whose security lens $name needs a human once every other lens has settled, with its lens copies removed and its sandbox closed",
  async ({ calls, reason }) => {
    const settles = Promise.withResolvers<void>();
    const agentRunner = runnerFor({
      ledger: {
        ...opens(done("Recorded every agent call.")),
        lenses: {
          completeness: [{ call: found(), until: settles.promise }],
          security: calls,
        },
      },
    });
    const events: DrainFeatureEvent[] = [];

    const draining = drain({ agentRunner }, (event) => {
      events.push(event);
      // Once the security lens's step has its last call, the completeness
      // lens may end.
      if (
        event.kind === "agent-call-ended" &&
        event.step === "security" &&
        agentRunner.calls.filter(
          (call) => call.kind === "lens-ran" || call.kind === "lens-retried",
        ).length ===
          calls.length + 2
      ) {
        settles.resolve();
      }
    });
    const result = await draining;

    const kinds = agentRunner.calls.map(callName);
    expect({
      ended: events
        .filter((event) => event.kind === "agent-call-ended")
        .map((event) => event.step)
        .slice(-2),
      last: kinds.slice(-2),
      outcome: result.kind === "finished" && result.storyRuns[0]?.outcome,
    }).toEqual({
      ended: ["security", "completeness"],
      last: ["lens-copies-removed", "closed"],
      outcome: { kind: "needs-human", reason },
    });
  },
);

test("a story whose two lenses have problems needs a human for both, named in the config's order", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: {
        security: [
          { kind: "failed", reason: "claude-code exited with code 1" },
        ],
        completeness: [{ kind: "ended-early", terminalReason: "max_turns" }],
      },
    },
  });

  const result = await drain({ agentRunner });

  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the completeness lens's agent call ended early (max_turns): it reached its maxTurns limit; the security lens's agent call failed: claude-code exited with code 1",
        },
      },
    ],
  });
});

test("retries a lens's missing result in its session, in its lens copy, with the lens's step settings, and reports each retry as it starts", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: { security: [lensNoResult(), found()] },
    },
  });
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ agentRunner }, (event) => events.push(event));

  const told = agentRunner.calls.flatMap((call) =>
    call.kind === "lens-ran" &&
    call.story === "ledger" &&
    call.lens === "security"
      ? [call.input]
      : [],
  );
  expect(told).toHaveLength(1);
  expect({
    retried: agentRunner.calls.filter(({ kind }) => kind === "lens-retried"),
    events: events.filter((event) => event.kind === "result-retry-started"),
    outcome: result.kind === "finished" && result.storyRuns[0]?.outcome.kind,
  }).toEqual({
    retried: [
      {
        kind: "lens-retried",
        story: "ledger",
        lens: "security",
        // What its first call was told, against which its result is read.
        input: told[0],
        retry: {
          session: "lens-session-ledger-security",
          problem: { kind: "missing" },
          retriesLeft: 1,
        },
        settings: DEFAULT_STEPS.lenses.security,
      },
    ],
    events: [
      {
        kind: "result-retry-started",
        story: { id: "ledger", title: "Story ledger" },
        step: "security",
        retry: 1,
        retries: 2,
        problem: { kind: "missing" },
      },
    ],
    outcome: "drained",
  });
});

test("removes a story's lens copies once every other lens has settled when a lens throws, then stops the drain with the error, with its sandbox closed", async () => {
  const error = new Error("The sandbox's disk is full.");
  const settles = Promise.withResolvers<void>();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: {
        completeness: [{ call: found(), until: settles.promise }],
        security: [{ call: error, until: Promise.resolve() }],
      },
    },
  });
  const events: DrainFeatureEvent[] = [];

  const draining = drain({ agentRunner }, (event) => {
    events.push(event);
    if (event.kind === "agent-call-ended" && event.step === "conventions") {
      settles.resolve();
    }
  });

  await expect(draining).rejects.toBe(error);
  expect({
    last: agentRunner.calls.map(callName).slice(-2),
    ended: events
      .filter((event) => event.kind === "agent-call-ended")
      .map((event) => event.step)
      .slice(-1),
    stepsEnded: events.filter(
      (event) => event.kind === "step-ended" && event.step !== "implementer",
    ),
  }).toEqual({
    last: ["lens-copies-removed", "closed"],
    ended: ["completeness"],
    stepsEnded: [],
  });
});

test("a story whose lens copies can't be added needs a human, who learns why, and no lens runs", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lensCopies: {
        fails: "fatal: '/s/ledger/lenses/security' already exists",
      },
    },
  });

  const result = await drain({ agentRunner, storyRuns });

  expect({
    calls: agentRunner.calls.map(callName),
    outcome: result.kind === "finished" && result.storyRuns[0]?.outcome,
    steps: storyRuns.saves.at(-1)?.steps.map(({ step }) => step),
  }).toEqual({
    calls: ["opened", "implemented", "full tests", "closed"],
    outcome: {
      kind: "needs-human",
      reason:
        "its lens copies couldn't be added: fatal: '/s/ledger/lenses/security' already exists",
    },
    steps: ["implementer", "full-checks"],
  });
});

test("drains a story that no lens reviews, with no review round, when the config's only lens doesn't apply", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const agentRunner = ledgerDrains();
  const events: DrainFeatureEvent[] = [];

  const result = await drain(
    { config: configWith({ lenses: ["ui-ux"] }), agentRunner, storyRuns },
    (event) => events.push(event),
  );

  expect({
    calls: agentRunner.calls.map(callName),
    rounds: events.filter(({ kind }) => kind.startsWith("review-round")),
    steps: storyRuns.saves.at(-1)?.steps.map(({ step }) => step),
    outcome: result.kind === "finished" && result.storyRuns[0]?.outcome.kind,
  }).toEqual({
    calls: ["opened", "implemented", "full tests", "closed"],
    rounds: [],
    steps: ["implementer", "full-checks"],
    outcome: "drained",
  });
});

test("starts each lens's step in the config's order before any lens runs, reports each agent call as it ends, and ends each step in the config's order once all have settled", async () => {
  const settles = Promise.withResolvers<void>();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      lenses: { completeness: [{ call: found(), until: settles.promise }] },
    },
  });
  const events: DrainFeatureEvent[] = [];

  await drain({ agentRunner }, (event) => {
    events.push(event);
    if (event.kind === "agent-call-ended" && event.step === "security") {
      settles.resolve();
    }
  });

  expect(
    events.flatMap((event) => {
      if (!("story" in event) || event.story === null) return [];
      if (event.kind.startsWith("review-round")) return [event.kind];
      return "step" in event && event.step !== "implementer"
        ? [`${event.kind} ${event.step}`]
        : [];
    }),
  ).toEqual([
    "review-round-started",
    "step-started completeness",
    "step-started conventions",
    "step-started security",
    "agent-call-ended conventions",
    "agent-call-ended security",
    "agent-call-ended completeness",
    "step-ended completeness",
    "step-ended conventions",
    "step-ended security",
    "review-round-ended",
  ]);
});

test("records a line in the ledger for each lens's agent call, with the lens's step settings", async () => {
  const ledger = new FakeLedger();

  await drain({ agentRunner: ledgerDrains(), ledger });

  expect(
    ledger.lines.flatMap((line) =>
      line.kind === "agent-call" &&
      line.story === "ledger" &&
      line.step !== "implementer"
        ? [
            [
              line.step,
              line.model,
              line.effort,
              line.transcript,
              line.leftovers,
            ],
          ]
        : [],
    ),
  ).toEqual(
    QUIET_LENSES.map((lens, index) => [
      lens,
      DEFAULT_STEPS.lenses[lens].model,
      DEFAULT_STEPS.lenses[lens].effort,
      `ledger/${index + 3}-${lens}.transcript.jsonl`,
      null,
    ]),
  );
});

test("runs no review round for a story whose fix loop needs a human", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          tests: [
            failing(1, "FAIL ledger.test.ts\n"),
            failing(1, "FAIL ledger.test.ts\n"),
          ],
        },
      },
      fixer: [FIXED],
    },
  });

  await drain({ agentRunner });

  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full tests",
    "fixed",
    "full tests",
    "closed",
  ]);
});

test("runs the fixer with its step settings when a full check fails, telling it the story, the full checks and the failing runs, and drains the story with the fixer's commit once they pass", async () => {
  const fixer: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "medium",
    maxTurns: 60,
    compactAt: 150_000,
  };
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: { tests: [failing(1, "FAIL ledger.test.ts\n"), PASSING] },
      },
      fixer: [FIXED],
    },
  });

  const result = await drain({
    config: configWith({
      checks: { fast: [], full: [TYPES, TESTS] },
      steps: { ...DEFAULT_STEPS, fixer },
    }),
    git,
    agentRunner,
  });

  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full types",
    "full tests",
    "fixed",
    "full types",
    "full tests",
    ...quietReview("ledger", 7).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(agentRunner.calls.find(({ kind }) => kind === "fixed")).toEqual({
    kind: "fixed",
    story: "ledger",
    input: {
      story: story(1, "ledger", "ready"),
      fullChecks: [TYPES, TESTS],
      failing: [
        {
          check: TESTS,
          tier: "full",
          startedAt: "2026-12-14T10:32:07.000Z",
          durationMs: 1_000,
          outcome: { kind: "failed", exitCode: 1 },
          output: "FAIL ledger.test.ts\n",
          log: "ledger/3-full-tests.log",
        },
      ],
    },
    settings: fixer,
  });
  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
  expect(git.tipOf("feature/accounting")).not.toBe(git.tipOf("main"));
});

test("resumes the previous fixer call's session in each later round, telling it the runs that fail now", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          tests: [failing(1, "FAIL one\n"), failing(1, "FAIL two\n"), PASSING],
        },
      },
      fixer: [
        fixerCall(3, FIXED, "fixer-session-1"),
        fixerCall(5, FIXED, "fixer-session-2"),
      ],
    },
  });

  await drain({ agentRunner });

  const resumed = agentRunner.calls.flatMap((call) =>
    call.kind === "fixer-resumed" ? [call.resume] : [],
  );
  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full tests",
    "fixed",
    "full tests",
    "fixer-resumed",
    "full tests",
    ...quietReview("ledger", 7).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(resumed).toEqual([
    {
      session: "fixer-session-1",
      failing: [
        expect.objectContaining({
          output: "FAIL two\n",
          log: "ledger/4-full-tests.log",
        }),
      ],
    },
  ]);
});

test("runs a fresh fixer call after one that reported no session", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          tests: [failing(1, "FAIL one\n"), failing(1, "FAIL two\n"), PASSING],
        },
      },
      fixer: [fixerCall(3, FIXED), FIXED],
    },
  });

  await drain({ agentRunner });

  expect(
    agentRunner.calls
      .map(({ kind }) => kind)
      .filter((kind) => kind === "fixed" || kind === "fixer-resumed"),
  ).toEqual(["fixed", "fixed"]);
});

test("a story whose full checks fail the same way after a fixer call needs a human, who learns which checks, and lands nothing", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          types: [
            failing(2, "error TS2304 at 10:32:07\n"),
            failing(2, "error TS2304 at 10:33:15\n"),
          ],
          tests: [failing(1, "FAIL one\n"), failing(1, "FAIL one\n")],
        },
      },
      fixer: [FIXED],
    },
  });

  const result = await drain({
    config: configWith({ checks: { fast: [], full: [TYPES, TESTS] } }),
    git,
    agentRunner,
  });

  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the fixer's run 1 left the full checks failing the same way: types and tests",
        },
      },
    ],
  });
  expect(agentRunner.calls.map(({ kind }) => kind).at(-1)).toBe("closed");
  expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
});

test("a story whose full checks still fail after the fixer's 5 runs needs a human, after 6 rounds of checks", async () => {
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          tests: [1, 2, 3, 4, 5, 6].map((n) => failing(1, `FAIL ${n}\n`)),
        },
      },
      fixer: [FIXED, FIXED, FIXED, FIXED, FIXED],
    },
  });

  const result = await drain({ agentRunner });

  const kinds = agentRunner.calls.map(({ kind }) => kind);
  expect({
    checks: kinds.filter((kind) => kind === "check-ran").length,
    fixerCalls: kinds.filter(
      (kind) => kind === "fixed" || kind === "fixer-resumed",
    ).length,
  }).toEqual({ checks: 6, fixerCalls: 5 });
  expect(result).toMatchObject({
    kind: "finished",
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason: "the full checks still fail after the fixer's 5 runs: tests",
        },
      },
    ],
  });
});

test.each<[string, AgentCallOutcome<null>, string]>([
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1: Interrupted." },
    "the fixer's agent call failed: claude-code exited with code 1: Interrupted.",
  ],
  [
    "ended early",
    { kind: "ended-early", terminalReason: "max_turns" },
    "the fixer's agent call ended early (max_turns): it reached its maxTurns limit",
  ],
  [
    "ended out of step with the host",
    {
      kind: "out-of-step",
      reason: "the sandbox's branch is gone from the host",
    },
    "the fixer's work isn't all on the host: the sandbox's branch is gone from the host",
  ],
])(
  "a story whose fixer's agent call %s needs a human, who learns why, and no check runs after it",
  async (_, outcome, reason) => {
    const git = new FakeGit();
    const agentRunner = runnerFor({
      ledger: {
        ...opens(done("Recorded every agent call.")),
        checks: { checks: { tests: [failing(1, "FAIL one\n")] } },
        fixer: [outcome],
      },
    });

    const result = await drain({ git, agentRunner });

    expect(agentRunner.calls.map(callName)).toEqual([
      "opened",
      "implemented",
      "full tests",
      "fixed",
      "closed",
    ]);
    expect(result).toMatchObject({
      kind: "finished",
      storyRuns: [{ outcome: { kind: "needs-human", reason } }],
    });
    expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
  },
);

test("reports each check run as it ends, and the fixer's step as it starts and ends, with its run among the fixer's 5", async () => {
  const events: DrainFeatureEvent[] = [];

  await drain({ agentRunner: fixedInOneRound() }, (event) =>
    events.push(event),
  );

  const ledger = { id: "ledger", title: "Story ledger" };
  expect(
    events.flatMap((event) => {
      if (event.kind === "check-run-ended") {
        return [`${event.kind} ${event.run.check.name}`];
      }
      return event.kind === "step-started" ||
        event.kind === "agent-call-ended" ||
        event.kind === "step-ended"
        ? [`${event.kind} ${event.step}`]
        : [];
    }),
  ).toEqual([
    "step-started implementer",
    "agent-call-ended implementer",
    "step-ended implementer",
    "check-run-ended tests",
    "step-started fixer",
    "agent-call-ended fixer",
    "step-ended fixer",
    "check-run-ended tests",
    ...quietReview("ledger", 5).steps,
    ...quietFeatureReview().steps,
  ]);
  expect(
    events.filter(
      (event) =>
        (event.kind === "step-started" || event.kind === "step-ended") &&
        event.step === "fixer",
    ),
  ).toEqual([
    {
      kind: "step-started",
      story: ledger,
      step: "fixer",
      settings: DEFAULT_STEPS.fixer,
      run: { number: 1, of: 5 },
    },
    { kind: "step-ended", story: ledger, step: "fixer", call: FIXED },
  ]);
  expect(events.find(({ kind }) => kind === "check-run-ended")).toEqual({
    kind: "check-run-ended",
    story: ledger,
    run: {
      check: TESTS,
      tier: "full",
      startedAt: "2026-12-14T10:32:07.000Z",
      durationMs: 1_000,
      outcome: { kind: "failed", exitCode: 1 },
      output: "FAIL ledger.test.ts\n  1 failed in 12ms\n",
      log: "ledger/2-full-tests.log",
    },
  });
});

test("records a line in the ledger for each check run, with that check's failure lines, among the agent calls' lines", async () => {
  const ledger = new FakeLedger();

  await drain({ agentRunner: fixedInOneRound(), ledger });

  const each = {
    kind: "check-run",
    drain: "2026-12-14T103205Z",
    feature: "accounting",
    story: "ledger",
    check: "tests",
    tier: "full",
    label: "",
    startedAt: "2026-12-14T10:32:07.000Z",
    durationMs: 1_000,
  } as const;
  expect(
    ledger.lines.map((line) =>
      line.kind === "agent-call" ? `${line.step} ${line.transcript}` : line,
    ),
  ).toEqual([
    "implementer ledger/1-implementer.transcript.jsonl",
    {
      ...each,
      outcome: "failed",
      exitCode: 1,
      fingerprint: ["1 failed in <time>", "FAIL ledger.test.ts"],
      output: "ledger/2-full-tests.log",
    },
    "fixer ledger/3-fixer.transcript.jsonl",
    {
      ...each,
      outcome: "passed",
      exitCode: 0,
      fingerprint: null,
      output: "ledger/4-full-tests.log",
    },
    ...quietReview("ledger", 5).transcripts,
    ...quietFeatureReview().transcripts,
  ]);
  expect(ledger.lines[2]).toMatchObject({
    model: DEFAULT_STEPS.fixer.model,
    effort: DEFAULT_STEPS.fixer.effort,
    outcome: "returned",
  });
});

test("saves each round of the full checks, with its failure fingerprint, and each fixer call, with its session, as each completes", async () => {
  const storyRuns = new FakeStoryRunRepository();

  await drain({ agentRunner: fixedInOneRound(), storyRuns });

  const implemented = {
    step: "implementer",
    outcome: done("Recorded every agent call."),
    session: "session-ledger",
  } as const;
  const failed: CompletedStep = {
    step: "full-checks",
    round: 0,
    checks: [{ check: "tests", outcome: { kind: "failed", exitCode: 1 } }],
    fingerprint: [
      {
        check: "tests",
        exitCode: 1,
        failures: ["1 failed in <time>", "FAIL ledger.test.ts"],
      },
    ],
  };
  const fixed: CompletedStep = {
    step: "fixer",
    round: 1,
    outcome: FIXED,
    session: "fixer-session-ledger",
  };
  const passed: CompletedStep = { ...TESTS_PASS, round: 1 };
  const reviewed = quietReview("ledger", 5).step;
  expect(storyRuns.saves.map(({ steps }) => steps)).toStrictEqual([
    [],
    [implemented],
    [implemented, failed],
    [implemented, failed, fixed],
    [implemented, failed, fixed, passed],
    [implemented, failed, fixed, passed, reviewed],
    [implemented, failed, fixed, passed, reviewed],
  ]);
});

test("closes a story's sandbox after its implementer, its full checks and its review round", async () => {
  const agentRunner = ledgerDrains();

  await drain({ agentRunner });

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "check-ran",
    ...quietReview("ledger", 3).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
});

test("closes a story's sandbox when its implementer throws, and stops the drain with the error", async () => {
  const error = new Error("The sandbox's disk is full.");
  const agentRunner = runnerFor({
    ledger: opens(error),
    report: opens(done("Summed up a drain.")),
  });

  const draining = drain({
    tracker: new FakeTracker([
      feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
    ]),
    agentRunner,
  });

  await expect(draining).rejects.toBe(error);
  expect(agentRunner.calls.map((call) => [call.kind, call.story])).toEqual([
    ["opened", "ledger"],
    ["implemented", "ledger"],
    ["closed", "ledger"],
  ]);
});

test("leaves a story in progress, without a drain note, when its implementer throws", async () => {
  const ledger = story(1, "ledger", "ready");
  const tracker = new FakeTracker([feature([ledger])]);
  const agentRunner = runnerFor({
    ledger: opens(new Error("The sandbox's disk is full.")),
  });

  await expect(drain({ tracker, agentRunner })).rejects.toThrow(
    "The sandbox's disk is full.",
  );
  expect(tracker.statusOf(ledger.source)).toBe("in-progress");
  expect(tracker.notesOf(ledger.source)).toEqual([]);
});

test("retries an implementer's missing result in its session, and drains the story with the commits of every agent call", async () => {
  const first = noResult({ kind: "missing" }, 1);
  const agentRunner = runnerFor({
    ledger: {
      kind: "opens",
      implementer: first,
      retries: [{ ...done("Recorded every agent call."), commits: 0 }],
    },
  });

  const result = await drain({ agentRunner });

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "retried",
    "check-ran",
    ...quietReview("ledger", 4).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(agentRunner.calls[2]).toEqual({
    kind: "retried",
    story: "ledger",
    retry: { session: SESSION, problem: { kind: "missing" }, retriesLeft: 1 },
    settings: DEFAULT_STEPS.implementer,
  });
  expect(result).toMatchObject({
    storyRuns: [
      { outcome: { kind: "drained", summary: "Recorded every agent call." } },
    ],
  });
});

test("a result still invalid after its second retry makes the story need a human, with the last problem as the reason", async () => {
  const missing = noResult({ kind: "missing" });
  const notJson = noResult({
    kind: "invalid-json",
    detail: "Unexpected token 'd'",
    block: "done",
  });
  const wrongShape = noResult({
    kind: "fails-schema",
    detail: "✖ Invalid input → at summary",
    block: '{"outcome": "done"}',
  });
  const agentRunner = runnerFor({
    ledger: {
      kind: "opens",
      implementer: missing,
      retries: [notJson, wrongShape],
    },
  });

  const result = await drain({ agentRunner });

  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "retried" ? [call.retry] : [],
    ),
  ).toEqual([
    { session: SESSION, problem: missing.problem, retriesLeft: 1 },
    { session: SESSION, problem: notJson.problem, retriesLeft: 0 },
  ]);
  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the implementer's result doesn't match its schema: ✖ Invalid input → at summary",
        },
      },
    ],
  });
});

test.each<[string, AgentCallOutcome<ImplementerResult>, string]>([
  [
    "fails",
    { kind: "failed", reason: "claude-code exited with code 1: Overloaded" },
    "the implementer's agent call failed: claude-code exited with code 1: Overloaded",
  ],
  [
    "ends out of step with the host",
    {
      kind: "out-of-step",
      reason:
        "the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
    },
    "the implementer's work isn't all on the host: the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
  ],
])(
  "a result retry that %s ends the retries, and the story needs a human, who gets its reason",
  async (_, retry, reason) => {
    const agentRunner = runnerFor({
      ledger: {
        kind: "opens",
        implementer: noResult({ kind: "missing" }),
        retries: [retry],
      },
    });

    const result = await drain({ agentRunner });

    expect(
      agentRunner.calls.filter((call) => call.kind === "retried"),
    ).toHaveLength(1);
    expect(result).toMatchObject({
      storyRuns: [{ outcome: { kind: "needs-human", reason } }],
    });
  },
);

test("a story whose implementer is done, with no commit in any of its agent calls, needs a human", async () => {
  const agentRunner = runnerFor({
    ledger: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }, 0),
      retries: [{ ...done("Recorded every agent call."), commits: 0 }],
    },
  });

  const result = await drain({ agentRunner });

  expect(result).toMatchObject({
    storyRuns: [
      {
        outcome: {
          kind: "needs-human",
          reason:
            "the implementer said it was done, but no commit reached its story branch",
        },
      },
    ],
  });
});

test("closes a story's sandbox when a result retry throws, and stops the drain with the error", async () => {
  const error = new Error("The sandbox's disk is full.");
  const agentRunner = runnerFor({
    ledger: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }),
      retries: [error],
    },
  });

  await expect(drain({ agentRunner })).rejects.toBe(error);
  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "retried",
    "closed",
  ]);
});

test("reports each result retry as it starts, and the step's end with the commits of all its agent calls", async () => {
  const events: DrainFeatureEvent[] = [];
  const retried = { ...done("Recorded every agent call."), commits: 0 };

  await drain(
    {
      agentRunner: runnerFor({
        ledger: {
          kind: "opens",
          implementer: noResult({ kind: "missing" }, 2),
          retries: [retried],
        },
      }),
    },
    (event) => events.push(event),
  );

  const ledger = { id: "ledger", title: "Story ledger" };
  expect(
    events.filter(
      (event) =>
        (event.kind === "step-started" ||
          event.kind === "result-retry-started" ||
          event.kind === "step-ended") &&
        event.step === "implementer",
    ),
  ).toEqual([
    {
      kind: "step-started",
      story: ledger,
      step: "implementer",
      settings: DEFAULT_STEPS.implementer,
    },
    {
      kind: "result-retry-started",
      story: ledger,
      step: "implementer",
      retry: 1,
      retries: 2,
      problem: { kind: "missing" },
    },
    {
      kind: "step-ended",
      story: ledger,
      step: "implementer",
      call: { ...retried, commits: 2 },
    },
  ]);
});

test("reports each story run and step as it starts and ends, and an earlier story branch kept as an attempt", async () => {
  const ledgerDone = done("Recorded every agent call.");
  const reportAsks = asks("Which currency should totals use?");
  const events: DrainFeatureEvent[] = [];
  const git = new FakeGit();
  git.commit("story/accounting/report", { "report.txt": "1\n" });

  await drain(
    {
      tracker: new FakeTracker([
        feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
      ]),
      git,
      agentRunner: runnerFor({
        ledger: opens(ledgerDone),
        report: opens(reportAsks),
      }),
    },
    (event) => events.push(event),
  );

  const ledger = { id: "ledger", title: "Story ledger" };
  const report = { id: "report", title: "Story report" };
  // Each agent call's and check run's own event has a test of its own.
  expect(
    events.filter(
      ({ kind }) => kind !== "agent-call-ended" && kind !== "check-run-ended",
    ),
  ).toEqual([
    {
      kind: "drain-started",
      feature: { slug: "accounting", title: "Accounting" },
      featureBranch: "feature/accounting",
      featureBranchCutFrom: "main",
      stories: [ledger, report],
    },
    {
      kind: "story-run-started",
      story: ledger,
      storyBranch: "story/accounting/ledger",
    },
    {
      kind: "step-started",
      story: ledger,
      step: "implementer",
      settings: DEFAULT_STEPS.implementer,
    },
    {
      kind: "step-ended",
      story: ledger,
      step: "implementer",
      call: ledgerDone,
    },
    ...quietReview("ledger", 3).events,
    {
      kind: "story-run-ended",
      story: ledger,
      storyBranch: "story/accounting/ledger",
      outcome: { kind: "drained", summary: "Recorded every agent call." },
    },
    {
      kind: "story-run-started",
      story: report,
      storyBranch: "story/accounting/report",
    },
    {
      kind: "earlier-attempt-kept",
      story: report,
      storyBranch: "story/accounting/report",
      keptAs: "story/accounting/report-attempt-1",
    },
    {
      kind: "step-started",
      story: report,
      step: "implementer",
      settings: DEFAULT_STEPS.implementer,
    },
    {
      kind: "step-ended",
      story: report,
      step: "implementer",
      call: reportAsks,
    },
    {
      kind: "story-run-ended",
      story: report,
      storyBranch: "story/accounting/report",
      outcome: {
        kind: "needs-human",
        reason: "the implementer asks: Which currency should totals use?",
      },
    },
    ...quietFeatureReview().events,
  ]);
});

test("reports a feature branch that exists as not cut", async () => {
  const events: DrainFeatureEvent[] = [];
  const git = new FakeGit();
  git.commit("feature/accounting", { "ledger.txt": "1\n" });

  await drain(
    {
      git,
      agentRunner: ledgerDrains(),
    },
    (event) => events.push(event),
  );

  expect(events[0]).toEqual({
    kind: "drain-started",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    stories: [{ id: "ledger", title: "Story ledger" }],
  });
});

test.each([
  [
    "a merge commit",
    (git: FakeGit) => git.commit("feature/accounting", { "ledger.txt": "1\n" }),
    "merge-commit",
  ],
  [
    "a fast-forward",
    (git: FakeGit) => git.createBranch("feature/accounting", "main"),
    "fast-forward",
  ],
] as const)(
  "reports main merged into the feature branch by %s",
  async (_, arrangeFeature, by) => {
    const git = new FakeGit();
    await arrangeFeature(git);
    git.commit("main", { "setup.txt": "1\n" });
    const events: DrainFeatureEvent[] = [];

    await drain({ git, agentRunner: ledgerDrains() }, (event) =>
      events.push(event),
    );

    expect(events[0]).toEqual({
      kind: "drain-started",
      feature: { slug: "accounting", title: "Accounting" },
      featureBranch: "feature/accounting",
      featureBranchMerged: { from: "main", by },
      stories: [{ id: "ledger", title: "Story ledger" }],
    });
  },
);

/** The implementer's step settings in the ledger's tests, none of them a default. */
const IMPLEMENTER: StepSettings = {
  model: "claude-sonnet-5-5",
  effort: "max",
  maxTurns: 40,
  compactAt: 250_000,
};

test("records a line in the ledger for every agent call, result retries and failed calls included, with the drain, the story, the step's settings and what the call left behind", async () => {
  const ledger = new FakeLedger();

  await drain({
    config: configWith({
      steps: { ...DEFAULT_STEPS, implementer: IMPLEMENTER },
    }),
    tracker: new FakeTracker([
      feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
    ]),
    agentRunner: runnerFor({
      ledger: {
        kind: "opens",
        implementer: {
          ...agentCall("ledger", 1, noResult({ kind: "missing" })),
          leftovers: "ledger/1-implementer.uncommitted.patch",
        },
        retries: [
          agentCall("ledger", 2, noResult({ kind: "missing" }, 0)),
          agentCall("ledger", 3, done("Recorded every agent call.")),
        ],
      },
      report: opens(CUT_OFF),
    }),
    ledger,
  });

  const each = {
    kind: "agent-call",
    drain: "2026-12-14T103205Z",
    feature: "accounting",
    step: "implementer",
    model: "claude-sonnet-5-5",
    effort: "max",
    label: "",
    costBasis: "list",
  } as const;
  // Each check run's line, and each lens's, has a test of its own.
  expect(
    ledger.lines.filter(
      (line) => line.kind === "agent-call" && line.step === "implementer",
    ),
  ).toEqual([
    {
      ...each,
      story: "ledger",
      startedAt: "2026-12-14T10:31:00.000Z",
      durationMs: 1_000,
      tokens: { input: 1, output: 10, cacheRead: 100, cacheWrite: 1_000 },
      costUsd: 0.25,
      turns: 2,
      compactions: 0,
      outcome: "no-result",
      terminalReason: "completed",
      transcript: "ledger/1-implementer.transcript.jsonl",
      leftovers: "ledger/1-implementer.uncommitted.patch",
    },
    {
      ...each,
      story: "ledger",
      startedAt: "2026-12-14T10:32:00.000Z",
      durationMs: 2_000,
      tokens: { input: 2, output: 20, cacheRead: 200, cacheWrite: 2_000 },
      costUsd: 0.5,
      turns: 4,
      compactions: 1,
      outcome: "no-result",
      terminalReason: "completed",
      transcript: "ledger/2-implementer.transcript.jsonl",
      leftovers: null,
    },
    {
      ...each,
      story: "ledger",
      startedAt: "2026-12-14T10:33:00.000Z",
      durationMs: 3_000,
      tokens: { input: 3, output: 30, cacheRead: 300, cacheWrite: 3_000 },
      costUsd: 0.75,
      turns: 6,
      compactions: 2,
      outcome: "returned",
      terminalReason: "completed",
      transcript: "ledger/3-implementer.transcript.jsonl",
      leftovers: null,
    },
    {
      ...each,
      story: "report",
      startedAt: "2026-12-14T10:36:30.000Z",
      durationMs: 3_750,
      tokens: null,
      costUsd: null,
      turns: null,
      compactions: 1,
      outcome: "failed",
      terminalReason: null,
      transcript: "report/1-implementer.transcript.jsonl",
      leftovers: null,
    },
  ]);
});

test("reports each agent call as it ends, result retries included, with the step's settings, before the step ends", async () => {
  const events: DrainFeatureEvent[] = [];
  const first = agentCall("ledger", 1, noResult({ kind: "missing" }));
  const retried = agentCall("ledger", 2, done("Recorded every agent call."));

  await drain(
    {
      config: configWith({
        steps: { ...DEFAULT_STEPS, implementer: IMPLEMENTER },
      }),
      agentRunner: runnerFor({
        ledger: { kind: "opens", implementer: first, retries: [retried] },
      }),
    },
    (event) => events.push(event),
  );

  const ledger = { id: "ledger", title: "Story ledger" };
  // A lens's agent calls have tests of their own.
  expect(
    events
      .filter((event) => "step" in event && event.step === "implementer")
      .map((event) => event.kind),
  ).toEqual([
    "step-started",
    "agent-call-ended",
    "result-retry-started",
    "agent-call-ended",
    "step-ended",
  ]);
  expect(
    events.filter(
      (event) =>
        event.kind === "agent-call-ended" && event.step === "implementer",
    ),
  ).toEqual([
    {
      kind: "agent-call-ended",
      story: ledger,
      step: "implementer",
      settings: IMPLEMENTER,
      call: first,
    },
    {
      kind: "agent-call-ended",
      story: ledger,
      step: "implementer",
      settings: IMPLEMENTER,
      call: retried,
    },
  ]);
});

test("never waits on the ledger while it runs, and waits for its writes before it finishes", async () => {
  const ledger = new FakeLedger({ held: true });
  const pendingWhileRunning: number[] = [];
  let finished = false;

  const drained = drain({
    agentRunner: runnerFor({
      ledger: {
        kind: "opens",
        implementer: noResult({ kind: "missing" }),
        retries: [done("Recorded every agent call.")],
        whileRunning: () => pendingWhileRunning.push(ledger.pending),
      },
    }),
    ledger,
  }).finally(() => {
    finished = true;
  });
  // Every other fake answers at once, so by now only the ledger holds the
  // drain up.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const finishedWhileHeld = finished;
  ledger.release();

  expect(await drained).toMatchObject({
    storyRuns: [{ outcome: { kind: "drained" } }],
  });
  // The retry ran while the first call's line was still being written.
  expect(pendingWhileRunning).toEqual([0, 1]);
  expect(finishedWhileHeld).toBe(false);
  expect(ledger.lines.map(({ outcome }) => outcome)).toEqual([
    "no-result",
    "returned",
    "passed",
    ...QUIET_LENSES.map(() => "returned"),
    // The feature review's lenses.
    ...QUIET_LENSES.map(() => "returned"),
  ]);
});

test.each([
  ["can't be written", new FakeLedger({ unwritable: "the disk is full" })],
  ["throws", new FakeLedger({ rejects: new Error("the disk is full") })],
])(
  "says, for each agent call and check run, when the ledger %s, and drains the story all the same",
  async (_, ledger) => {
    const events: DrainFeatureEvent[] = [];

    const result = await drain(
      {
        agentRunner: runnerFor({
          ledger: {
            kind: "opens",
            implementer: noResult({ kind: "missing" }),
            retries: [done("Recorded every agent call.")],
          },
        }),
        ledger,
      },
      (event) => events.push(event),
    );

    const notWritten = {
      kind: "ledger-not-written",
      story: { id: "ledger", title: "Story ledger" },
      reason: "the disk is full",
    };
    const implementer = { kind: "agent-call", step: "implementer" };
    expect(events.filter(({ kind }) => kind === "ledger-not-written")).toEqual([
      { ...notWritten, about: implementer },
      { ...notWritten, about: implementer },
      { ...notWritten, about: { kind: "check-run", check: "tests" } },
      ...QUIET_LENSES.map((step) => ({
        ...notWritten,
        about: { kind: "agent-call", step },
      })),
      ...QUIET_LENSES.map((step) => ({
        ...notWritten,
        story: null,
        about: { kind: "agent-call", step },
      })),
    ]);
    expect(result).toMatchObject({
      kind: "finished",
      storyRuns: [{ outcome: { kind: "drained" } }],
    });
  },
);

test("waits for the ledger's writes before it stops on an error, so the lines of the calls before it come first", async () => {
  const ledger = new FakeLedger({ held: true });
  let stopped = false;

  const drained = drain({
    agentRunner: runnerFor({
      ledger: {
        kind: "opens",
        implementer: noResult({ kind: "missing" }),
        retries: [new Error("The sandbox broke.")],
      },
    }),
    ledger,
  }).catch((error: unknown) => {
    stopped = true;
    throw error;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const stoppedWhileHeld = stopped;
  ledger.release();

  await expect(drained).rejects.toThrow("The sandbox broke.");
  expect(stoppedWhileHeld).toBe(false);
  expect(ledger.lines.map(({ outcome }) => outcome)).toEqual(["no-result"]);
});

/** The full checks' round after the implementer, as the fake config's `tests` passes. */
const TESTS_PASS: Extract<CompletedStep, { step: "full-checks" }> = {
  step: "full-checks",
  round: 0,
  checks: [{ check: "tests", outcome: { kind: "passed" } }],
};

/** The ledger story's first story run, as it starts. */
const LEDGER_RUN: StoryRun = {
  feature: "accounting",
  story: "ledger",
  number: 1,
  storyBranch: "story/accounting/ledger",
  steps: [],
};

test("saves a drained story's story run as it starts, after its implementer, and as it ends", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const implemented = done(
    "Recorded every agent call.",
    "feat(ledger): record every agent call",
  );

  await drain({
    agentRunner: runnerFor({ ledger: opens(implemented) }),
    storyRuns,
  });

  // The fake agent runner's session, for a call that gives none.
  const step = {
    step: "implementer",
    outcome: implemented,
    session: "session-ledger",
  } as const;
  const reviewed = quietReview("ledger", 3).step;
  expect(storyRuns.saves).toStrictEqual([
    LEDGER_RUN,
    { ...LEDGER_RUN, steps: [step] },
    { ...LEDGER_RUN, steps: [step, TESTS_PASS] },
    { ...LEDGER_RUN, steps: [step, TESTS_PASS, reviewed] },
    {
      ...LEDGER_RUN,
      steps: [step, TESTS_PASS, reviewed],
      outcome: {
        kind: "drained",
        summary: "Recorded every agent call.",
        subject: "feat(ledger): record every agent call",
      },
    },
  ]);
});

test("saves the implementer's step once, after its result retries, with the commits of every agent call and the session of the last", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const retried = { ...done("Recorded every agent call."), commits: 0 };

  await drain({
    agentRunner: runnerFor({
      ledger: {
        kind: "opens",
        implementer: {
          ...agentCall("ledger", 1, noResult({ kind: "missing" }, 1)),
          session: SESSION,
        },
        // A session apart from the first call's, so the test tells them apart.
        retries: [
          { ...agentCall("ledger", 2, retried), session: LATER_SESSION },
        ],
      },
    }),
    storyRuns,
  });

  const step = {
    step: "implementer",
    outcome: { ...retried, commits: 1 },
    session: LATER_SESSION,
  } as const;
  const reviewed = quietReview("ledger", 4).step;
  expect(storyRuns.saves.map(({ steps }) => steps)).toStrictEqual([
    [],
    [step],
    [step, TESTS_PASS],
    [step, TESTS_PASS, reviewed],
    [step, TESTS_PASS, reviewed],
  ]);
});

test("saves an implementer's failed agent call as its step, then the story run as needing a human", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const failed = {
    kind: "failed",
    reason: "claude-code exited with code 1: Interrupted.",
  } as const;

  await drain({
    agentRunner: runnerFor({ ledger: opens(failed) }),
    storyRuns,
  });

  expect(storyRuns.saves.at(-1)).toStrictEqual({
    ...LEDGER_RUN,
    steps: [
      { step: "implementer", outcome: failed, session: "session-ledger" },
    ],
    outcome: {
      kind: "needs-human",
      reason:
        "the implementer's agent call failed: claude-code exited with code 1: Interrupted.",
    },
  });
});

test("leaves a story run saved as started, with no step completed and no outcome, when its implementer throws", async () => {
  const ledger = story(1, "ledger", "ready");
  const tracker = new FakeTracker([feature([ledger])]);
  const storyRuns = new FakeStoryRunRepository();

  await expect(
    drain({
      tracker,
      agentRunner: runnerFor({
        ledger: opens(new Error("The sandbox's disk is full.")),
      }),
      storyRuns,
    }),
  ).rejects.toThrow("The sandbox's disk is full.");

  expect(storyRuns.saves).toStrictEqual([LEDGER_RUN]);
  expect(tracker.statusOf(ledger.source)).toBe("in-progress");
});

test.each([
  {
    name: "its sandbox doesn't open",
    arrange: () => ({
      agentRunner: runnerFor({
        ledger: {
          kind: "unavailable",
          reason: "story/accounting/ledger is checked out in another worktree",
        },
      }),
    }),
    reason:
      "its sandbox didn't open: story/accounting/ledger is checked out in another worktree",
  },
  {
    name: "its earlier story branch is checked out",
    arrange: () => {
      const git = new FakeGit();
      git.commit("story/accounting/ledger", { "ledger.txt": "1\n" });
      git.checkOut("story/accounting/ledger", "/work/ledger");
      return { git, agentRunner: ledgerDrains() };
    },
    reason:
      "its earlier story branch, story/accounting/ledger, is checked out in /work/ledger",
  },
])(
  "saves a story run with no step, as needing a human, when $name",
  async ({ arrange, reason }) => {
    const storyRuns = new FakeStoryRunRepository();

    await drain({ ...arrange(), storyRuns });

    expect(storyRuns.saves).toStrictEqual([
      LEDGER_RUN,
      { ...LEDGER_RUN, outcome: { kind: "needs-human", reason } },
    ]);
  },
);

test("saves the implementer's step of a story whose work didn't land, and the story run as needing a human", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  const implemented = done("Recorded every agent call.");

  await drain({
    git,
    agentRunner: runnerFor({
      ledger: opens(implemented, () => {
        git.commit("feature/accounting", { "hotfix.txt": "1\n" });
      }),
    }),
    storyRuns,
  });

  expect(storyRuns.saves.at(-1)).toStrictEqual({
    ...LEDGER_RUN,
    steps: [
      { step: "implementer", outcome: implemented, session: "session-ledger" },
      TESTS_PASS,
      quietReview("ledger", 3).step,
    ],
    outcome: {
      kind: "needs-human",
      reason: "its work didn't land: feature/accounting moved while it ran",
    },
  });
});

test("numbers a story's story run after its earlier ones, once a person sets the story back to ready", async () => {
  const storyRuns = new FakeStoryRunRepository();
  await storyRuns.start({
    feature: "accounting",
    story: "ledger",
    storyBranch: "story/accounting/ledger",
  });

  await drain({ agentRunner: ledgerDrains(), storyRuns });

  expect(await storyRuns.latest("accounting", "ledger")).toMatchObject({
    kind: "found",
    storyRun: { number: 2, outcome: { kind: "drained" } },
  });
});

test.each([
  { save: "as it starts", from: 1, calls: [], lines: [] },
  {
    save: "after its implementer",
    from: 2,
    calls: ["opened", "implemented", "closed"],
    lines: ["returned"],
  },
  {
    save: "after its full checks",
    from: 3,
    calls: ["opened", "implemented", "check-ran", "closed"],
    lines: ["returned", "passed"],
  },
  {
    save: "after its review round",
    from: 4,
    calls: [
      "opened",
      "implemented",
      "check-ran",
      ...quietReview("ledger", 3).calls,
      "closed",
    ],
    lines: ["returned", "passed", ...QUIET_LENSES.map(() => "returned")],
  },
  {
    save: "as it ends",
    from: 5,
    calls: [
      "opened",
      "implemented",
      "check-ran",
      ...quietReview("ledger", 3).calls,
      "closed",
    ],
    lines: ["returned", "passed", ...QUIET_LENSES.map(() => "returned")],
  },
])(
  "stops the drain with the error of a story run's save that fails $save, with its sandbox closed, its story in progress and its ledger lines written",
  async ({ from, calls, lines }) => {
    const error = new Error("ENOSPC: no space left on device, write");
    const ledgerStory = story(1, "ledger", "ready");
    const tracker = new FakeTracker([
      feature([ledgerStory, story(2, "report", "ready")]),
    ]);
    const agentRunner = runnerFor({
      ledger: opens(done("Recorded every agent call.")),
      report: opens(done("Summed up a drain.")),
    });
    const ledger = new FakeLedger();

    await expect(
      drain({
        tracker,
        agentRunner,
        ledger,
        storyRuns: new FakeStoryRunRepository({ rejects: error, from }),
      }),
    ).rejects.toBe(error);

    expect({
      calls: agentRunner.calls.map(({ kind }) => kind),
      status: tracker.statusOf(ledgerStory.source),
      notes: tracker.notesOf(ledgerStory.source),
      lines: ledger.lines.map(({ outcome }) => outcome),
    }).toEqual({ calls, status: "in-progress", notes: [], lines });
  },
);

test.each([
  {
    name: "waits on a story that needs a human",
    implementer: asks("Which currency should totals use?"),
    dependencies: ["ledger"],
    whileRunning: (_tracker: FakeTracker, _report: Story) => {},
    // As it starts, after its implementer, and as it ends.
    saves: 3,
  },
  {
    name: "had its status changed during the drain",
    implementer: done("Recorded every agent call."),
    dependencies: [],
    whileRunning: (tracker: FakeTracker, report: Story) => {
      tracker.setStatus(report.source, "draft");
    },
    // Its full checks' round and its review round besides.
    saves: 5,
  },
  {
    name: "has a status that can't be written",
    implementer: done("Recorded every agent call."),
    dependencies: [],
    whileRunning: (tracker: FakeTracker, report: Story) => {
      tracker.remove(report.source);
    },
    saves: 5,
  },
])(
  "saves no story run for a story that $name, which is skipped",
  async ({ implementer, dependencies, whileRunning, saves }) => {
    const report = story(2, "report", "ready", dependencies);
    const tracker = new FakeTracker([
      feature([story(1, "ledger", "ready"), report]),
    ]);
    const storyRuns = new FakeStoryRunRepository();

    const result = await drain({
      tracker,
      agentRunner: runnerFor({
        ledger: opens(implementer, () => {
          whileRunning(tracker, report);
        }),
      }),
      storyRuns,
    });

    expect(result).toMatchObject({ skipped: [{ story: { id: "report" } }] });
    expect(storyRuns.saves.map(({ story: id }) => id)).toEqual(
      Array.from({ length: saves }, () => "ledger"),
    );
  },
);

test("saves no story run when drain has no sandbox", async () => {
  const storyRuns = new FakeStoryRunRepository();

  const result = await drain({ storyRuns });

  expect(result.kind).toBe("no-sandbox");
  expect(storyRuns.saves).toEqual([]);
});

test.each([
  [
    "no story is ready",
    new FakeTracker([feature([story(1, "ledger", "drained")])]),
  ],
  [
    "the feature can't be read",
    new FakeTracker([], {
      accounting: [{ source: "accounting/feature.md", reason: "has no title" }],
    }),
  ],
])("records nothing in the ledger when %s", async (_, tracker) => {
  const ledger = new FakeLedger();

  await drain({ tracker, agentRunner: ledgerDrains(), ledger });

  expect(ledger.lines).toEqual([]);
});

test("after the last story, reviews the feature once, on feature-review/<slug> cut from the feature branch, in a sandbox of its own, with every lens but UI/UX", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), commitsEach(git)),
  });
  const events: DrainFeatureEvent[] = [];

  await drain({ git, agentRunner }, (event) => events.push(event));

  expect(git.tipOf("feature-review/accounting")).toBe(
    git.tipOf("feature/accounting"),
  );
  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full tests",
    ...quietReview("ledger", 3).calls,
    "closed",
    ...quietFeatureReview().calls,
  ]);
  expect(
    agentRunner.calls.find((call) => call.story === FEATURE_REVIEW_SANDBOX),
  ).toEqual({
    kind: "opened",
    story: FEATURE_REVIEW_SANDBOX,
    branch: "feature-review/accounting",
  });
  expect(
    events.filter(
      (event) =>
        event.kind !== "agent-call-ended" &&
        (!("story" in event) || event.story === null) &&
        event.kind !== "drain-started",
    ),
  ).toEqual(quietFeatureReview().events);
});

test("tells the feature review's lenses the feature, its changes since main, and the full check runs of the last story the drain drained", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), () => {
      git.commit("story/accounting/ledger", { "ledger.txt": "1\n" });
    }),
    report: opens(done("Summed up the ledger."), () => {
      git.commit("story/accounting/report", { "report.txt": "1\n" });
    }),
  });
  const tracker = new FakeTracker([
    feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
  ]);

  await drain({ git, tracker, agentRunner });

  const lensRuns = agentRunner.calls.filter(
    (call) => call.kind === "lens-ran" && call.story === FEATURE_REVIEW_SANDBOX,
  );
  expect(lensRuns).toEqual(
    QUIET_LENSES.map((lens) => ({
      kind: "lens-ran",
      story: FEATURE_REVIEW_SANDBOX,
      lens,
      input: {
        feature: { title: "Accounting", description: "Keep count." },
        round: 1,
        changes: {
          base: git.tipOf("main"),
          head: git.tipOf("feature/accounting"),
          files: [
            expect.objectContaining({ path: "ledger.txt" }),
            expect.objectContaining({ path: "report.txt" }),
          ],
        },
        fullChecks: [
          {
            check: TESTS,
            tier: "full",
            startedAt: "2026-12-14T10:32:07.000Z",
            durationMs: 1_000,
            outcome: { kind: "passed" },
            output: "",
            log: "report/2-full-tests.log",
          },
        ],
        numberFrom: 1,
        earlier: [],
      },
      settings: DEFAULT_STEPS.lenses[lens],
    })),
  );
});

test("lands nothing when the feature review's triage routes nothing, and keeps its outcome in the drain's result", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), commitsEach(git)),
  });

  const result = await drain({ git, agentRunner });

  const tip = git.tipOf("feature/accounting") ?? "";
  expect(git.commitOf(tip)?.squash).toMatchObject({
    kind: "story",
    story: "ledger",
  });
  expect(result).toEqual({
    kind: "finished",
    feature: { slug: "accounting", title: "Accounting" },
    featureBranch: "feature/accounting",
    storyRuns: [
      {
        story: { id: "ledger", title: "Story ledger" },
        storyBranch: "story/accounting/ledger",
        outcome: { kind: "drained", summary: "Recorded every agent call." },
      },
    ],
    skipped: [],
    featureReview: {
      featureReviewBranch: "feature-review/accounting",
      outcome: { kind: "nothing-to-land" },
      deferred: [],
      declined: [],
    },
    drainSummary: ".sandcastle-drain/runs/2026-12-14T103205Z/summary.md",
  });
});

test.each<{
  when: string;
  deps: (git: FakeGit) => Promise<{
    readonly tracker?: FakeTracker;
    readonly config?: FakeConfigSource;
    readonly agentRunner: FakeAgentRunner;
  }>;
}>([
  {
    when: "every story it ran needs a human",
    deps: () =>
      Promise.resolve({
        agentRunner: runnerFor({
          ledger: opens(asks("Which file should the ledger go in?")),
        }),
      }),
  },
  {
    when: "it skipped every ready story",
    deps: () =>
      Promise.resolve({
        tracker: new FakeTracker([
          feature([
            story(1, "ledger", "needs-human"),
            story(2, "report", "ready", ["ledger"]),
          ]),
        ]),
        agentRunner: runnerFor({}),
      }),
  },
  {
    when: "the only drained story drained in an earlier drain",
    deps: async (git) => {
      await landEarlier(git, "ledger", "Recorded every agent call.");
      return {
        tracker: new FakeTracker([
          feature([story(1, "ledger", "drained"), story(2, "report", "ready")]),
        ]),
        agentRunner: runnerFor({
          report: opens(asks("Which currency should totals use?")),
        }),
      };
    },
  },
  {
    when: "the config names no lens but UI/UX",
    deps: () =>
      Promise.resolve({
        config: configWith({ lenses: ["ui-ux"] }),
        agentRunner: ledgerDrains(),
      }),
  },
])(
  "reviews no feature when $when: no feature review branch, sandbox or event, and none in the drain's result",
  async ({ deps }) => {
    const git = new FakeGit();
    const { agentRunner, ...rest } = await deps(git);
    const events: DrainFeatureEvent[] = [];

    const result = await drain({ git, agentRunner, ...rest }, (event) =>
      events.push(event),
    );

    expect({
      branch: git.tipOf("feature-review/accounting"),
      sandboxes: agentRunner.calls.filter(
        (call) => call.story === FEATURE_REVIEW_SANDBOX,
      ),
      events: events.filter(({ kind }) => kind.startsWith("feature-review")),
      kind: result.kind,
      featureReview: result.kind === "finished" && "featureReview" in result,
    }).toEqual({
      branch: undefined,
      sandboxes: [],
      events: [],
      kind: "finished",
      featureReview: false,
    });
  },
);

test.each<{
  when: string;
  deps: (git: FakeGit) => {
    readonly tracker?: FakeTracker;
    readonly agentRunner: FakeAgentRunner;
  };
  /** The log of the full check run the lenses are told. */
  log: string;
}>([
  {
    when: "its review round 1 sent the polisher nothing",
    deps: () => ({ agentRunner: ledgerDrains() }),
    log: "ledger/2-full-tests.log",
  },
  {
    when: "its last re-review's findings were polished and checked",
    deps: (git) => {
      const defects = [1, 2, 3].map((n) => finding("security", n, "defect"));
      return {
        agentRunner: runnerFor({
          ledger: {
            ...opens(done("Recorded every agent call."), commitsEach(git)),
            lenses: { security: defects.map((defect) => found(defect)) },
            polisher: defects.map((defect) => polished([fixedIt(defect)])),
          },
        }),
      };
    },
    // The fix loop's after the third polish, the sandbox's run 15.
    log: "ledger/15-full-tests.log",
  },
  {
    when: "nothing changed since its review round",
    deps: (git) => ({
      agentRunner: runnerFor({
        ledger: {
          ...opens(done("Recorded every agent call."), (step) => {
            if (step === "implementer") {
              git.commit("story/accounting/ledger", { "ledger.txt": "1\n" });
            }
          }),
          lenses: { security: [found(DEFECT)] },
          polisher: [polished([declinedIt(DEFECT)], 0)],
        },
      }),
    }),
    // The fix loop's after the polish, the sandbox's run 7.
    log: "ledger/7-full-tests.log",
  },
  {
    when: "a story after it needed a human",
    deps: () => ({
      tracker: new FakeTracker([
        feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
      ]),
      agentRunner: runnerFor({
        ledger: opens(done("Recorded every agent call.")),
        report: opens(asks("Which currency should totals use?")),
      }),
    }),
    log: "ledger/2-full-tests.log",
  },
])(
  "tells the feature review's lenses the last full check runs of the last story the drain drained, when $when",
  async ({ deps, log }) => {
    const git = new FakeGit();
    const { agentRunner, ...rest } = deps(git);

    await drain({ git, agentRunner, ...rest });

    expect(
      agentRunner.calls.flatMap((call) =>
        call.kind === "lens-ran" && call.story === FEATURE_REVIEW_SANDBOX
          ? [call.input.fullChecks.map((run) => run.log)]
          : [],
      ),
    ).toEqual(QUIET_LENSES.map(() => [log]));
  },
);

test.each([
  {
    proposes: "a subject",
    subject: "fix(ledger): guard the ledger's last line",
    expected: "fix(ledger): guard the ledger's last line",
  },
  {
    proposes: "no subject",
    subject: undefined,
    expected: "Polish the feature review's findings",
  },
])(
  "polishes the findings its triage routes after setup, then runs the fix loop, with no re-review, and lands the polish as one commit on the feature branch, whose subject is the polisher's when it proposes $proposes",
  async ({ subject, expected }) => {
    const git = new FakeGit();
    const defect = finding("security", 1, "defect");
    let ledgerSquash: string | undefined;
    const agentRunner = runnerFor({
      ledger: opens(done("Recorded every agent call."), commitsEach(git)),
      [FEATURE_REVIEW_SANDBOX]: {
        kind: "opens",
        lenses: { security: [found(defect)] },
        polisher: [
          {
            kind: "returned",
            result: {
              dispositions: [fixedIt(defect)],
              ...(subject === undefined ? {} : { subject }),
            },
            commits: 1,
          },
        ],
        whileRunning: () => {
          ledgerSquash = git.tipOf("feature/accounting");
          git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
        },
      },
    });
    const events: DrainFeatureEvent[] = [];

    const result = await drain(
      { config: configWith({ setup: "npm ci" }), git, agentRunner },
      (event) => events.push(event),
    );

    const calls = agentRunner.calls.filter(
      (call) => call.story === FEATURE_REVIEW_SANDBOX,
    );
    expect(calls.map(callName)).toEqual([
      "opened",
      "lens-copies-added",
      ...QUIET_LENSES.map(() => "lens-ran"),
      "lens-copies-removed",
      "setup-ran",
      "polished",
      "full tests",
      "closed",
    ]);
    const reviewed = calls.find((call) => call.kind === "lens-ran");
    expect(calls.find((call) => call.kind === "polished")).toEqual({
      kind: "polished",
      story: FEATURE_REVIEW_SANDBOX,
      input: {
        feature: { title: "Accounting", description: "Keep count." },
        findings: [defect],
        changes: reviewed?.kind === "lens-ran" && reviewed.input.changes,
        fastChecks: [],
      },
      settings: DEFAULT_STEPS.polisher,
    });
    expect(
      events.filter(({ kind }) => kind === "setup-ended").at(-1),
    ).toMatchObject({ story: null, run: { command: "npm ci" } });
    const tip = git.commitOf(git.tipOf("feature/accounting") ?? "");
    expect(tip).toMatchObject({
      parents: [ledgerSquash],
      files: { "ledger.txt": "1\n", "reviewed.txt": "1\n" },
      squash: {
        kind: "feature-review",
        feature: "accounting",
        subject: expected,
        summary: "- The security lens's finding 1.",
      },
    });
    expect(result).toMatchObject({
      featureReview: { outcome: { kind: "landed" } },
    });
    expect(events.at(-1)).toEqual({
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome: { kind: "landed" },
    });
  },
);

test("routes a feature review's design finding to the polisher when it's in a file the feature changed since main, in this drain or an earlier one, and defers one in any other file or in none", async () => {
  const git = new FakeGit();
  await landEarlier(git, "audit", "Kept an audit trail.");
  const inAudit = finding("completeness", 1, "design", { file: "audit.txt" });
  const inReadme = finding("completeness", 2, "design", { file: "README.md" });
  const nowhere: Finding = {
    id: "completeness-3",
    lens: "completeness",
    category: "design",
    summary: "The completeness lens's finding 3.",
    evidence: { source: "code", quote: "lines.slice(0, -1)" },
    suggestedFix: "",
  };
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), commitsEach(git)),
    [FEATURE_REVIEW_SANDBOX]: {
      kind: "opens",
      lenses: { completeness: [found(inAudit, inReadme, nowhere)] },
      polisher: [polished([declinedIt(inAudit)], 0)],
    },
  });

  const result = await drain({
    git,
    tracker: new FakeTracker([
      feature([story(1, "audit", "drained"), story(2, "ledger", "ready")]),
    ]),
    agentRunner,
  });

  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "polished" && call.story === FEATURE_REVIEW_SANDBOX
        ? [call.input.findings]
        : [],
    ),
  ).toEqual([[inAudit]]);
  expect(result).toMatchObject({
    featureReview: { deferred: [inReadme, nowhere] },
  });
});

test.each<{
  name: string;
  script: ConstructorParameters<typeof FakeAgentRunner>[0][string];
  config?: Partial<Config>;
  reason: string;
}>([
  {
    name: "fix loop fails the same way after the fixer",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
      checks: {
        checks: {
          tests: [
            failing(1, "FAIL ledger.test.ts\n"),
            failing(1, "FAIL ledger.test.ts\n"),
          ],
        },
      },
      fixer: [{ kind: "returned", result: null, commits: 1 }],
    },
    reason:
      "the fixer's run 1 left the full checks failing the same way: tests",
  },
  {
    name: "polisher gives no valid result after its 2 result retries",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polisherNoResult(), polisherNoResult(), polisherNoResult()],
    },
    reason: "the polisher's reply has no <polisher-result> block",
  },
  {
    name: "polisher says it fixed a finding with no commit",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)], 0)],
    },
    reason:
      "the polisher said it fixed 1 finding, but no commit reached its branch",
  },
  {
    name: "setup fails",
    script: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      checks: { setup: failing(254, "npm ERR! code ENOENT\n") },
    },
    config: { setup: "npm ci" },
    reason: "its setup failed (exit 254): npm ERR! code ENOENT",
  },
  {
    name: "lens copies can't be added",
    script: {
      kind: "opens",
      lensCopies: {
        fails: "fatal: '/s/_feature-review/lenses/security' already exists",
      },
    },
    reason:
      "its lens copies couldn't be added: fatal: '/s/_feature-review/lenses/security' already exists",
  },
  {
    name: "security lens's agent call fails",
    script: {
      kind: "opens",
      lenses: {
        security: [
          { kind: "failed", reason: "claude-code exited with code 1" },
        ],
      },
    },
    reason:
      "the security lens's agent call failed: claude-code exited with code 1",
  },
  {
    name: "sandbox doesn't open",
    script: { kind: "unavailable", reason: "Docker isn't running" },
    reason: "its sandbox didn't open: Docker isn't running",
  },
])(
  "a feature review whose $name needs a human, who learns why, closes its sandbox, and lands nothing",
  async ({ script, config, reason }) => {
    const git = new FakeGit();
    const agentRunner = runnerFor({
      ledger: opens(done("Recorded every agent call."), commitsEach(git)),
      [FEATURE_REVIEW_SANDBOX]:
        script.kind === "opens"
          ? {
              ...script,
              // Its polisher and fixer commit, so there would be something
              // to land.
              whileRunning: () => {
                git.commit("feature-review/accounting", {
                  "reviewed.txt": "1\n",
                });
              },
            }
          : script,
    });
    const events: DrainFeatureEvent[] = [];
    let ledgerSquash: string | undefined;

    const result = await drain(
      { config: configWith(config ?? {}), git, agentRunner },
      (event) => {
        events.push(event);
        if (event.kind === "story-run-ended") {
          ledgerSquash = git.tipOf("feature/accounting");
        }
      },
    );

    const outcome = { kind: "needs-human", reason };
    expect(result).toMatchObject({ featureReview: { outcome } });
    expect(events.at(-1)).toEqual({
      kind: "feature-review-ended",
      featureReviewBranch: "feature-review/accounting",
      featureBranch: "feature/accounting",
      outcome,
    });
    expect(git.tipOf("feature/accounting")).toBe(ledgerSquash);
    expect(
      agentRunner.calls
        .filter((call) => call.story === FEATURE_REVIEW_SANDBOX)
        .at(-1)?.kind,
    ).toBe(script.kind === "opens" ? "closed" : undefined);
  },
);

test("lands nothing when the feature review's polisher declines every finding with no commit, and its checks pass", async () => {
  const git = new FakeGit();
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), commitsEach(git)),
    [FEATURE_REVIEW_SANDBOX]: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([declinedIt(DEFECT)], 0)],
    },
  });
  let ledgerSquash: string | undefined;

  const result = await drain({ git, agentRunner }, (event) => {
    if (event.kind === "story-run-ended") {
      ledgerSquash = git.tipOf("feature/accounting");
    }
  });

  expect(
    agentRunner.calls
      .filter((call) => call.story === FEATURE_REVIEW_SANDBOX)
      .map(callName)
      .slice(-3),
  ).toEqual(["polished", "full tests", "closed"]);
  expect(git.tipOf("feature/accounting")).toBe(ledgerSquash);
  expect(result).toMatchObject({
    featureReview: { outcome: { kind: "nothing-to-land" } },
  });
});

test("keeps a feature review branch that an earlier drain left as an attempt, says so, and cuts its branch afresh from the feature branch", async () => {
  const git = new FakeGit();
  const earlier = git.commit("feature-review/accounting", {
    "earlier.txt": "1\n",
  });
  const agentRunner = ledgerDrains();
  const events: DrainFeatureEvent[] = [];

  const result = await drain({ git, agentRunner }, (event) =>
    events.push(event),
  );

  expect(events.find(({ kind }) => kind === "feature-review-started")).toEqual({
    kind: "feature-review-started",
    featureReviewBranch: "feature-review/accounting",
    keptAs: "feature-review/accounting-attempt-1",
  });
  expect(git.tipOf("feature-review/accounting-attempt-1")).toBe(earlier);
  expect(git.tipOf("feature-review/accounting")).toBe(
    git.tipOf("feature/accounting"),
  );
  expect(result).toMatchObject({
    featureReview: { outcome: { kind: "nothing-to-land" } },
  });
});

test.each<{
  name: string;
  before: (git: FakeGit) => void;
  whileRunning: (git: FakeGit) => void;
  reason: string;
}>([
  {
    name: "an earlier feature review branch is checked out",
    before: (git) => {
      git.commit("feature-review/accounting", { "earlier.txt": "1\n" });
      git.checkOut("feature-review/accounting", "/work/review");
    },
    whileRunning: () => {},
    reason:
      "its earlier branch, feature-review/accounting, is checked out in /work/review",
  },
  {
    name: "the feature branch moved while it ran",
    before: () => {},
    whileRunning: (git) => {
      git.commit("feature/accounting", { "hotfix.txt": "1\n" });
    },
    reason: "its polish didn't land: feature/accounting moved while it ran",
  },
  {
    name: "the feature branch was checked out while it ran",
    before: () => {},
    whileRunning: (git) => {
      git.checkOut("feature/accounting", "/work/accounting");
    },
    reason:
      "its polish didn't land: feature/accounting is checked out in /work/accounting",
  },
])(
  "a feature review needs a human, and lands nothing, when $name",
  async ({ before, whileRunning, reason }) => {
    const git = new FakeGit();
    before(git);
    const agentRunner = runnerFor({
      ledger: opens(done("Recorded every agent call."), commitsEach(git)),
      [FEATURE_REVIEW_SANDBOX]: {
        kind: "opens",
        lenses: { security: [found(DEFECT)] },
        polisher: [polished([fixedIt(DEFECT)])],
        whileRunning: () => {
          git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
          whileRunning(git);
        },
      },
    });
    const events: DrainFeatureEvent[] = [];

    const result = await drain({ git, agentRunner }, (event) =>
      events.push(event),
    );

    expect(result).toMatchObject({
      featureReview: { outcome: { kind: "needs-human", reason } },
    });
    expect(
      events.filter(({ kind }) => kind.startsWith("feature-review")),
    ).toEqual([
      {
        kind: "feature-review-started",
        featureReviewBranch: "feature-review/accounting",
      },
      {
        kind: "feature-review-ended",
        featureReviewBranch: "feature-review/accounting",
        featureBranch: "feature/accounting",
        outcome: { kind: "needs-human", reason },
      },
    ]);
    expect(
      git.commitOf(git.tipOf("feature/accounting") ?? "")?.files,
    ).not.toHaveProperty("reviewed.txt");
  },
);

test.each([
  {
    checks: "pass",
    tests: [{ exitCode: 0, output: "" }],
    outcome: { kind: "landed" },
  },
  {
    checks: "fail the same way after the fixer",
    tests: [failing(1, "FAIL one\n"), failing(1, "FAIL one\n")],
    outcome: {
      kind: "needs-human",
      reason:
        "the fixer's run 1 left the full checks failing the same way: tests",
    },
  },
])(
  "keeps the feature review's deferred findings, in triage's order, and the polisher's declined ones, with its reasons, in the drain's result, when its checks $checks",
  async ({ tests, outcome }) => {
    const git = new FakeGit();
    const slow = finding("completeness", 1, "performance");
    const gap = finding("completeness", 2, "acceptance gap");
    const unlabelled = finding("security", 1, "accessibility");
    const injection = finding("security", 2, "security");
    const agentRunner = runnerFor({
      ledger: opens(done("Recorded every agent call."), commitsEach(git)),
      [FEATURE_REVIEW_SANDBOX]: {
        kind: "opens",
        lenses: {
          completeness: [found(slow, gap)],
          security: [found(unlabelled, injection)],
        },
        polisher: [polished([fixedIt(gap), declinedIt(injection)])],
        checks: { checks: { tests } },
        fixer: [{ kind: "returned", result: null, commits: 1 }],
        whileRunning: () => {
          git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
        },
      },
    });

    const result = await drain({ git, agentRunner });

    expect(result.kind === "finished" && result.featureReview).toEqual({
      featureReviewBranch: "feature-review/accounting",
      outcome,
      deferred: [slow, unlabelled],
      declined: [{ finding: injection, reason: "security-2 would add scope." }],
    });
  },
);

test("records the feature review's agent calls and check runs in the ledger with no story, its transcripts and logs under its sandbox's id", async () => {
  const git = new FakeGit();
  const ledger = new FakeLedger();
  const agentRunner = runnerFor({
    ledger: opens(done("Recorded every agent call."), commitsEach(git)),
    [FEATURE_REVIEW_SANDBOX]: {
      kind: "opens",
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
      whileRunning: () => {
        git.commit("feature-review/accounting", { "reviewed.txt": "1\n" });
      },
    },
  });

  await drain({ git, agentRunner, ledger });

  expect(
    ledger.lines.flatMap((line) => {
      if (line.story !== null) return [];
      return line.kind === "agent-call"
        ? [`${line.step} ${line.transcript}`]
        : [`${line.check} ${line.output}`];
    }),
  ).toEqual([
    ...quietFeatureReview().transcripts,
    "polisher _feature-review/4-polisher.transcript.jsonl",
    "tests _feature-review/5-full-tests.log",
  ]);
});

test("writes a drain summary as the drain ends: each story it considered, in drain order, with its outcome and the findings it left for a person, the feature review's, and the time and tokens of each and of the whole drain", async () => {
  const git = new FakeGit();
  const summaries = new FakeDrainSummaryWriter();
  // README.md is no file the story or the feature changed.
  const design = finding("completeness", 1, "design", { file: "README.md" });
  const naming = finding("conventions", 1, "convention");
  const agentRunner = runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: { completeness: [found(design)], conventions: [found(naming)] },
      polisher: [polished([declinedIt(naming)], 0)],
    },
    report: opens(asks("Which currency should totals use?")),
    [FEATURE_REVIEW_SANDBOX]: {
      kind: "opens",
      lenses: { completeness: [found(design)], security: [found(DEFECT)] },
      polisher: [polished([declinedIt(DEFECT)], 0)],
    },
  });

  await drain({
    tracker: new FakeTracker([
      feature([
        story(1, "ledger", "ready"),
        story(2, "report", "ready"),
        story(3, "total", "ready", ["report"]),
      ]),
    ]),
    git,
    agentRunner,
    summaries,
  });

  // Each fake agent call takes 1 s and 370 tokens, at $0.01, and each check
  // run takes 1 s.
  expect(summaries.written).toMatchObject([
    {
      drain: "2026-12-14T103205Z",
      feature: { slug: "accounting", title: "Accounting" },
      featureBranch: "feature/accounting",
      stories: [
        {
          kind: "ran",
          story: { id: "ledger", title: "Story ledger" },
          storyBranch: "story/accounting/ledger",
          outcome: { kind: "drained", summary: "Recorded every agent call." },
          left: {
            deferred: [design],
            declined: [
              { finding: naming, reason: "conventions-1 would add scope." },
            ],
          },
          // The implementer, three lenses, the polisher, and in round 2,
          // which reviews the polisher's commit, conventions and security,
          // with the full checks after the implementer and after the polish.
          total: {
            durationMs: 9_000,
            agentCalls: 7,
            checkRuns: 2,
            tokens: 2_590,
            costUsd: costNear(0.07),
            unknownTokens: 0,
            unknownCost: 0,
          },
        },
        {
          kind: "ran",
          story: { id: "report", title: "Story report" },
          storyBranch: "story/accounting/report",
          outcome: {
            kind: "needs-human",
            reason: "the implementer asks: Which currency should totals use?",
          },
          left: { deferred: [], declined: [] },
          total: {
            durationMs: 1_000,
            agentCalls: 1,
            checkRuns: 0,
            tokens: 370,
            costUsd: costNear(0.01),
          },
        },
        {
          kind: "skipped",
          story: { id: "total", title: "Story total" },
          reason: {
            kind: "waiting",
            on: [
              {
                story: { id: "report", title: "Story report" },
                status: "needs-human",
              },
            ],
          },
        },
      ],
      featureReview: {
        kind: "ran",
        featureReviewBranch: "feature-review/accounting",
        outcome: { kind: "nothing-to-land" },
        left: {
          deferred: [design],
          declined: [
            { finding: DEFECT, reason: "security-1 would add scope." },
          ],
        },
        // Three lenses and the polisher, and the full checks after it.
        total: {
          durationMs: 5_000,
          agentCalls: 4,
          checkRuns: 1,
          tokens: 1_480,
          costUsd: costNear(0.04),
        },
      },
      total: {
        durationMs: 15_000,
        agentCalls: 12,
        checkRuns: 3,
        tokens: 4_440,
        costUsd: costNear(0.12),
      },
    },
  ]);
});

test("gives back in its result where a person finds the drain summary", async () => {
  const result = await drain({ agentRunner: ledgerDrains() });

  expect(result).toMatchObject({
    kind: "finished",
    drainSummary: ".sandcastle-drain/runs/2026-12-14T103205Z/summary.md",
  });
});

test("leaves out of the drain summary a finding the polisher declined once its lens reports it resolved in the next review round, though its story run keeps it declined", async () => {
  const git = new FakeGit();
  const storyRuns = new FakeStoryRunRepository();
  const summaries = new FakeDrainSummaryWriter();
  const naming = finding("conventions", 1, "convention");
  const agentRunner = runnerFor({
    ledger: {
      // The polisher commits, so round 2 reviews what it changed.
      ...opens(done("Recorded every agent call."), commitsEach(git)),
      lenses: { conventions: [found(naming), resolved("conventions-1")] },
      polisher: [polished([declinedIt(naming)])],
    },
  });

  await drain({ git, agentRunner, storyRuns, summaries });

  expect(
    storyRuns.saves
      .at(-1)
      ?.steps.flatMap((step) =>
        step.step === "polisher" ? step.declined : [],
      ),
  ).toEqual([{ finding: naming, reason: "conventions-1 would add scope." }]);
  expect(summaries.written[0]?.stories).toMatchObject([
    { story: { id: "ledger" }, left: { deferred: [], declined: [] } },
  ]);
});

test("counts in the drain summary every agent call and check run, though the ledger couldn't write their lines", async () => {
  const ledger = new FakeLedger({ unwritable: "the disk is full" });
  const summaries = new FakeDrainSummaryWriter();

  await drain({ agentRunner: ledgerDrains(), ledger, summaries });

  expect(ledger.lines).toEqual([]);
  // The implementer, the full check `tests`, and three lenses for the story
  // and for the feature review.
  expect(summaries.written[0]?.total).toMatchObject({
    agentCalls: 7,
    checkRuns: 1,
  });
});

test.each<{
  when: string;
  deps: () => Partial<Parameters<typeof drainFeature>[1]>;
}>([
  {
    when: "no story is ready",
    deps: () => ({
      tracker: new FakeTracker([feature([story(1, "ledger", "drained")])]),
      agentRunner: ledgerDrains(),
    }),
  },
  {
    when: "the config can't be read",
    deps: () => ({
      config: new FakeConfigSource({
        kind: "unreadable",
        problems: [CONFIG_PROBLEM],
      }),
      agentRunner: ledgerDrains(),
    }),
  },
  { when: "drain has no sandbox", deps: () => ({ agentRunner: undefined }) },
  {
    when: "main conflicts with the feature branch",
    deps: () => {
      const git = new FakeGit();
      git.commit("feature/accounting", { "ledger.txt": "Ours.\n" });
      git.commit("main", { "ledger.txt": "Theirs.\n" });
      return { git, agentRunner: ledgerDrains() };
    },
  },
])(
  "writes no drain summary when the drain ends before any story: $when",
  async ({ deps }) => {
    const summaries = new FakeDrainSummaryWriter();

    const result = await drain({ ...deps(), summaries });

    expect(result.kind).not.toBe("finished");
    expect(summaries.written).toEqual([]);
  },
);

test("writes no drain summary when the drain stops partway", async () => {
  const summaries = new FakeDrainSummaryWriter();

  const drained = drain({
    agentRunner: ledgerDrains(),
    storyRuns: new FakeStoryRunRepository({
      rejects: new Error("the disk is full"),
      from: 2,
    }),
    summaries,
  });

  await expect(drained).rejects.toThrow("the disk is full");
  expect(summaries.written).toEqual([]);
});

test("stops with the error of a drain summary it can't write, once the ledger's writes have all ended", async () => {
  const ledger = new FakeLedger({ held: true });
  let pendingAtWrite: number | undefined;
  const summaries: DrainSummaryWriter = {
    write: async () => {
      pendingAtWrite = ledger.pending;
      throw new Error("can't write the drain summary: the disk is full");
    },
  };

  const drained = drain({ agentRunner: ledgerDrains(), ledger, summaries });
  // Every other fake answers at once, so by now only the ledger holds the
  // drain up.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const writtenWhileHeld = pendingAtWrite !== undefined;
  ledger.release();

  await expect(drained).rejects.toThrow(
    "can't write the drain summary: the disk is full",
  );
  expect({ writtenWhileHeld, pendingAtWrite }).toEqual({
    writtenWhileHeld: false,
    pendingAtWrite: 0,
  });
});

/**
 * A fake agent runner that replays this script, by sandbox id, with a quiet
 * feature review unless the script gives its own: its sandbox opens, and its
 * lenses, unscripted, find nothing.
 */
function runnerFor(
  script: ConstructorParameters<typeof FakeAgentRunner>[0],
): FakeAgentRunner {
  return new FakeAgentRunner({
    [FEATURE_REVIEW_SANDBOX]: { kind: "opens" },
    ...script,
  });
}

/** An agent runner on which the ledger story drains. */
function ledgerDrains(): FakeAgentRunner {
  return runnerFor({
    ledger: opens(done("Recorded every agent call.")),
  });
}

/**
 * A story whose sandbox opens and whose implementer ends this way, after
 * `whileRunning` runs, as it runs during each of its implementer's, fixer's
 * and polisher's agent calls.
 */
function opens(
  implementer:
    AgentCall<ImplementerResult> | AgentCallOutcome<ImplementerResult> | Error,
  whileRunning?: (step: Step) => void,
) {
  return {
    kind: "opens",
    implementer,
    ...(whileRunning === undefined ? {} : { whileRunning }),
  } as const;
}

/** An implementer that is done, with one commit. */
function done(
  summary: string,
  subject?: string,
): Extract<AgentCallOutcome<ImplementerResult>, { kind: "returned" }> {
  return {
    kind: "returned",
    result: {
      outcome: { kind: "done" },
      criteria: [],
      summary,
      ...(subject === undefined ? {} : { subject }),
    },
    commits: 1,
  };
}

/**
 * Lands a story's work on the accounting feature branch as an earlier drain
 * did, cutting the branch from main if it's missing.
 */
async function landEarlier(
  git: FakeGit,
  id: string,
  summary: string,
): Promise<void> {
  const storyBranch = `story/accounting/${id}`;
  await git.createBranch("feature/accounting", "main");
  await git.createBranch(storyBranch, "feature/accounting");
  git.commit(storyBranch, { [`${id}.txt`]: "1\n" });
  await git.squashBranch(storyBranch, "feature/accounting", {
    kind: "story",
    story: id,
    subject: `feat(${id}): drain ${id}`,
    summary,
  });
}

const LINT: Check = { name: "lint", command: "npm run lint" };
const TYPES: Check = { name: "types", command: "npm run typecheck" };
/** The fake config source's own full check. */
const TESTS: Check = { name: "tests", command: "npm test" };

/** A check run, as the fake check runner takes it, that passes. */
const PASSING = { exitCode: 0, output: "" } as const;

/** A check run, as the fake check runner takes it, that fails. */
function failing(exitCode: number, output: string) {
  return { exitCode, output } as const;
}

/** A fixer's agent call that made a commit. */
const FIXED: AgentCallOutcome<null> = {
  kind: "returned",
  result: null,
  commits: 1,
};

/**
 * The fixer's agent call, the sandbox's `n`th run, which came to this
 * outcome, in this session if it reported one.
 */
function fixerCall(
  n: number,
  outcome: AgentCallOutcome<null>,
  session?: string,
): AgentCall<null> {
  return {
    outcome,
    startedAt: `2026-12-14T10:4${n}:00.000Z`,
    durationMs: n * 1_000,
    tokens: { input: n, output: n * 10, cacheRead: n * 100, cacheWrite: 0 },
    costUsd: n / 4,
    turns: n * 2,
    terminalReason: "completed",
    compactions: 0,
    transcript: `ledger/${n}-fixer.transcript.jsonl`,
    ...(session === undefined ? {} : { session }),
  };
}

/**
 * A fake agent runner on which the ledger story's implementer is done, its
 * full check `tests` fails, the fixer commits a fix, and `tests` passes.
 */
function fixedInOneRound(): FakeAgentRunner {
  return runnerFor({
    ledger: {
      ...opens(done("Recorded every agent call.")),
      checks: {
        checks: {
          tests: [
            failing(1, "FAIL ledger.test.ts\n  1 failed in 12ms\n"),
            PASSING,
          ],
        },
      },
      fixer: [FIXED],
    },
  });
}

/**
 * A story's quiet review round under the fake config's defaults, whose
 * lenses all find nothing, as a test that checks every call, event, save or
 * ledger line sees it. Its lenses' agent calls are the sandbox's runs `from`
 * to `from + 2`.
 */
function quietReview(storyId: string, from: number) {
  return quietRound({
    heading: { id: storyId, title: `Story ${storyId}` },
    sandbox: storyId,
    from,
    uiUx: "no-ui-globs",
  });
}

/**
 * The feature review under the fake config's defaults, whose lenses all find
 * nothing, as a test that checks every call, event or ledger line sees it:
 * its sandbox opens, its round reviews, and its sandbox closes. Its lenses'
 * agent calls are its sandbox's runs `from` to `from + 2`.
 */
function quietFeatureReview(from = 1) {
  const round = quietRound({
    heading: null,
    sandbox: FEATURE_REVIEW_SANDBOX,
    from,
    uiUx: "not-in-feature-review",
  });
  const featureReviewBranch = "feature-review/accounting";
  const nothingToLand = { kind: "nothing-to-land" } as const;
  return {
    ...round,
    calls: ["opened", ...round.calls, "closed"],
    events: [
      { kind: "feature-review-started", featureReviewBranch },
      ...round.events,
      {
        kind: "feature-review-ended",
        featureReviewBranch,
        featureBranch: "feature/accounting",
        outcome: nothingToLand,
      },
    ] satisfies DrainFeatureEvent[],
    /** What the drain's result keeps of it. */
    result: {
      featureReviewBranch,
      outcome: nothingToLand,
      deferred: [],
      declined: [],
    },
  };
}

/**
 * A quiet review round under the fake config's defaults, a story's or the
 * feature review's, whose lenses all find nothing. Its lenses' agent calls
 * are the sandbox's runs `from` to `from + 2`.
 */
function quietRound({
  heading,
  sandbox,
  from,
  uiUx,
}: {
  /** The story's heading, or `null` for the feature review. */
  readonly heading: { readonly id: string; readonly title: string } | null;
  /** The sandbox's id, which names its transcripts. */
  readonly sandbox: string;
  readonly from: number;
  /** Why UI/UX doesn't review. */
  readonly uiUx: "no-ui-globs" | "not-in-feature-review";
}): {
  /** The fake agent runner's calls, by their kind. */
  readonly calls: readonly string[];
  /** The round's events, all but its agent calls'. */
  readonly events: readonly DrainFeatureEvent[];
  /** Its lenses' step events and agent calls' events, as `<kind> <step>`. */
  readonly steps: readonly string[];
  /** Its agent calls' ledger lines, as `<step> <transcript>`. */
  readonly transcripts: readonly string[];
  /** The step it saves. */
  readonly step: unknown;
} {
  const nothing = {
    kind: "returned",
    result: { findings: [], previous: [] },
    commits: 0,
  } as const;
  const routed = { polisher: [], deferred: [], dropped: [] };
  return {
    calls: [
      "lens-copies-added",
      ...QUIET_LENSES.map(() => "lens-ran"),
      "lens-copies-removed",
    ],
    events: [
      {
        kind: "review-round-started",
        story: heading,
        round: 1,
        lenses: QUIET_LENSES,
        notApplicable: [{ lens: "ui-ux", because: uiUx }],
      },
      ...QUIET_LENSES.map((lens): DrainFeatureEvent => ({
        kind: "step-started",
        story: heading,
        step: lens,
        settings: DEFAULT_STEPS.lenses[lens],
      })),
      ...QUIET_LENSES.map((lens): DrainFeatureEvent => ({
        kind: "step-ended",
        story: heading,
        step: lens,
        call: nothing,
      })),
      {
        kind: "review-round-ended",
        story: heading,
        round: 1,
        triage: routed,
        reopened: [],
      },
    ],
    steps: ["step-started", "agent-call-ended", "step-ended"].flatMap((kind) =>
      QUIET_LENSES.map((lens) => `${kind} ${lens}`),
    ),
    transcripts: QUIET_LENSES.map(
      (lens, index) =>
        `${lens} ${sandbox}/${from + index}-${lens}.transcript.jsonl`,
    ),
    step: {
      step: "review-round",
      round: 1,
      head: anyCommit,
      sandboxHead: `sandbox-head-${sandbox}-1`,
      lenses: QUIET_LENSES.map((lens) => ({
        lens,
        outcome: nothing,
        session: `lens-session-${sandbox}-${lens}`,
      })),
      ...routed,
      reopened: [],
    },
  };
}

/**
 * A lens's finding, numbered as drain numbers it, about `ledger.txt` unless
 * it names another file, and with evidence unless it's unproven.
 */
function finding(
  lens: Lens,
  n: number,
  category: Category,
  {
    file = "ledger.txt",
    proven = true,
  }: { file?: string; proven?: boolean } = {},
): Finding {
  return {
    id: `${lens}-${n}`,
    lens,
    category,
    summary: `The ${lens} lens's finding ${n}.`,
    file,
    ...(proven
      ? { evidence: { source: "code", quote: "lines.slice(0, -1)" } }
      : {}),
    suggestedFix: "",
  };
}

/** A lens's agent call that returned these findings. */
function found(...findings: Finding[]): AgentCallOutcome<LensResult> {
  return { kind: "returned", result: { findings, previous: [] }, commits: 0 };
}

/**
 * A lens's agent call in a re-review that found nothing new, and reported
 * its earlier finding with this id unresolved.
 */
function unresolved(id: string): AgentCallOutcome<LensResult> {
  return {
    kind: "returned",
    result: { findings: [], previous: [{ id, resolved: false }] },
    commits: 0,
  };
}

/**
 * A lens's agent call in a re-review that found nothing new, and reported
 * its earlier finding with this id resolved.
 */
function resolved(id: string): AgentCallOutcome<LensResult> {
  return {
    kind: "returned",
    result: { findings: [], previous: [{ id, resolved: true }] },
    commits: 0,
  };
}

/** A cost in US dollars, as near this one as adding cents in floats gets. */
function costNear(usd: number): unknown {
  return expect.closeTo(usd, 5);
}

/** The polisher's agent call that answered so, with this many commits. */
function polished(
  dispositions: readonly Disposition[],
  commits = 1,
): AgentCallOutcome<PolisherResult> {
  return { kind: "returned", result: { dispositions }, commits };
}

/** The polisher's disposition that it fixed this finding. */
function fixedIt({ id }: Finding): Disposition {
  return { findingId: id, outcome: "fixed", reason: `Fixed ${id}.` };
}

/** The polisher's disposition that it declined this finding. */
function declinedIt({ id }: Finding): Disposition {
  return {
    findingId: id,
    outcome: "declined",
    reason: `${id} would add scope.`,
  };
}

/** The polisher's agent call with no `<polisher-result>` block. */
function polisherNoResult(): Extract<
  AgentCallOutcome<PolisherResult>,
  { kind: "no-result" }
> {
  return {
    kind: "no-result",
    problem: { kind: "missing" },
    commits: 0,
    session: "polisher-session-ledger",
  };
}

/**
 * Commits a file on the ledger story's branch each time an agent call runs:
 * `ledger.txt` for the first, then `polished.txt` with the call's number.
 */
function commitsEach(git: FakeGit): () => void {
  let calls = 0;
  return () => {
    calls += 1;
    git.commit(
      "story/accounting/ledger",
      calls === 1 ? { "ledger.txt": "1\n" } : { "polished.txt": `${calls}\n` },
    );
  };
}

/** Whether an event is about the polisher's step. */
function isPolisherEvent(event: DrainFeatureEvent): boolean {
  return "step" in event && event.step === "polisher";
}

/** A lens's agent call with no `<lens-result>` block. */
function lensNoResult(): AgentCallOutcome<LensResult> {
  return {
    kind: "no-result",
    problem: { kind: "missing" },
    commits: 0,
    session: "lens-session-ledger-security",
  };
}

/** A fake agent runner's call by its kind, and a check run by its tier and check. */
function callName(call: FakeAgentRunner["calls"][number]): string {
  return call.kind === "check-ran"
    ? `${call.tier} ${call.check.name}`
    : call.kind;
}

/** The session every implementer in these tests reports. */
const SESSION = "5e55a0b1-1ed9-4c4e-8f00-000000000001";

/** Another session. */
const LATER_SESSION = "5e55a0b1-1ed9-4c4e-8f00-000000000002";

/** An agent call whose result drain can't use, with this many commits. */
function noResult(
  problem: ResultProblem,
  commits = 1,
): Extract<AgentCallOutcome<ImplementerResult>, { kind: "no-result" }> {
  return { kind: "no-result", problem, commits, session: SESSION };
}

/**
 * The implementer's `n`th agent call in its story's sandbox, which came to
 * this outcome, with figures that grow with `n`.
 */
function agentCall(
  storyId: string,
  n: number,
  outcome: AgentCallOutcome<ImplementerResult>,
): AgentCall<ImplementerResult> {
  return {
    outcome,
    startedAt: `2026-12-14T10:3${n}:00.000Z`,
    durationMs: n * 1_000,
    tokens: {
      input: n,
      output: n * 10,
      cacheRead: n * 100,
      cacheWrite: n * 1_000,
    },
    costUsd: n / 4,
    turns: n * 2,
    terminalReason: "completed",
    compactions: n - 1,
    transcript: `${storyId}/${n}-implementer.transcript.jsonl`,
  };
}

/** The report story's implementer, cut off before its `result` event. */
const CUT_OFF: AgentCall<ImplementerResult> = {
  outcome: { kind: "failed", reason: "claude-code exited with code 1" },
  startedAt: "2026-12-14T10:36:30.000Z",
  durationMs: 3_750,
  compactions: 1,
  transcript: "report/1-implementer.transcript.jsonl",
};

/** An implementer that asks a person a question. */
function asks(question: string): AgentCallOutcome<ImplementerResult> {
  return {
    kind: "returned",
    result: {
      outcome: { kind: "needs-human", question },
      criteria: [],
      summary: "Stopped to ask.",
    },
    commits: 0,
  };
}

/**
 * Drains the accounting feature. Unless the test gives its own, the config
 * sets nothing, the tracker holds one ready story, git holds main, and drain
 * has no sandbox.
 */
function drain(
  deps: Partial<Parameters<typeof drainFeature>[1]>,
  onEvent: (event: DrainFeatureEvent) => void = () => {},
): ReturnType<typeof drainFeature> {
  return drainFeature(
    "accounting",
    {
      config: new FakeConfigSource(),
      tracker: new FakeTracker([feature([story(1, "ledger", "ready")])]),
      git: new FakeGit(),
      agentRunner: undefined,
      drain: "2026-12-14T103205Z",
      ledger: new FakeLedger(),
      storyRuns: new FakeStoryRunRepository(),
      summaries: new FakeDrainSummaryWriter(),
      ...deps,
    },
    onEvent,
  );
}

/**
 * A config source whose config is the fake's own, with each of these in
 * place of its default: every step's defaults, no setup, no fast check, the
 * full check `tests`, every lens and no UI globs.
 */
function configWith(config: Partial<Config>): FakeConfigSource {
  return new FakeConfigSource({
    kind: "read",
    config: {
      checks: { fast: [], full: [{ name: "tests", command: "npm test" }] },
      lenses: LENSES,
      uiFiles: [],
      steps: DEFAULT_STEPS,
      ...config,
    },
  });
}

/** The status of each story in the tracker now. */
function statusesOf(
  tracker: FakeTracker,
  stories: readonly Story[],
): (StoryStatus | undefined)[] {
  return stories.map(({ source }) => tracker.statusOf(source));
}

function feature(stories: readonly Story[]): Feature {
  return {
    slug: "accounting",
    title: "Accounting",
    description: "Keep count.",
    stories,
  };
}

function story(
  number: number,
  id: string,
  status: StoryStatus,
  dependencies: readonly string[] = [],
): Story {
  return {
    id,
    number,
    title: `Story ${id}`,
    status,
    dependencies,
    text: `## Acceptance criteria\n\n- ${id} works`,
    acceptanceCriteria: [`${id} works`],
    source: `accounting/${String(number).padStart(2, "0")}-${id}.md`,
  };
}
