import { expect, test } from "vitest";
import type { AgentCall } from "../../domain/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../domain/agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../../domain/implementer-result/implementer-result.ts";
import type { Config } from "../../domain/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/config/constants/default-steps.ts";
import type { Feature } from "../../domain/feature/feature.ts";
import type { StepSettings } from "../../domain/step-settings/step-settings.ts";
import type { StoryRun } from "../../domain/story-run/story-run.ts";
import type { Story } from "../../domain/story/story.ts";
import type { StoryStatus } from "../../domain/story/types/story-status.ts";
import { FakeAgentRunner } from "../contracts/agent-runner/fakes/fake-agent-runner.ts";
import { FakeConfigSource } from "../contracts/config-source/fakes/fake-config-source.ts";
import { FakeGit } from "../contracts/git/fakes/fake-git.ts";
import { FakeLedger } from "../contracts/ledger/fakes/fake-ledger.ts";
import { FakeStoryRunRepository } from "../contracts/story-run-repository/fakes/fake-story-run-repository.ts";
import { FakeTracker } from "../contracts/tracker/fakes/fake-tracker.ts";
import { drainFeature } from "./drain-feature.ts";
import type { DrainFeatureEvent } from "./types/drain-feature-event.ts";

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
  const agentRunner = new FakeAgentRunner({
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
  expect(events.filter((event) => event.kind === "step-started")).toEqual([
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
  const agentRunner = new FakeAgentRunner({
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
  ]);
});

test("lands a drained story on the feature branch as one squash commit, and nothing of a story that needs a human", async () => {
  const git = new FakeGit();
  const main = git.tipOf("main");
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
    ledger: opens({
      kind: "out-of-step",
      reason:
        "the story branch's tree is 4b825dc on the host and 9d1c2e7 in the sandbox",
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
            "the implementer's work isn't all on the host: the story branch's tree is 4b825dc on the host and 9d1c2e7 in the sandbox",
        },
      },
    ],
  });
});

test("a story whose feature branch moved while it ran needs a human, and lands nothing", async () => {
  const git = new FakeGit();
  let moved: string | undefined;
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  });
});

test("sets a story in progress before its story run starts, then to how it ended, with a drain note that says why", async () => {
  const ledger = story(1, "ledger", "ready");
  const report = story(2, "report", "ready");
  const tracker = new FakeTracker([feature([ledger, report])]);
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  ).toEqual(["ledger", "budget"]);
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
    agentRunner: new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({});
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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

test("closes a story's sandbox after its implementer", async () => {
  const agentRunner = ledgerDrains();

  await drain({ agentRunner });

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "closed",
  ]);
});

test("closes a story's sandbox when its implementer throws, and stops the drain with the error", async () => {
  const error = new Error("The sandbox's disk is full.");
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
    "closed",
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
  const agentRunner = new FakeAgentRunner({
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
        "the story branch's tree is 4b825dc on the host and 9d1c2e7 in the sandbox",
    },
    "the implementer's work isn't all on the host: the story branch's tree is 4b825dc on the host and 9d1c2e7 in the sandbox",
  ],
])(
  "a result retry that %s ends the retries, and the story needs a human, who gets its reason",
  async (_, retry, reason) => {
    const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
  const agentRunner = new FakeAgentRunner({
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
      agentRunner: new FakeAgentRunner({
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
        event.kind === "step-started" ||
        event.kind === "result-retry-started" ||
        event.kind === "step-ended",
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
      agentRunner: new FakeAgentRunner({
        ledger: opens(ledgerDone),
        report: opens(reportAsks),
      }),
    },
    (event) => events.push(event),
  );

  const ledger = { id: "ledger", title: "Story ledger" };
  const report = { id: "report", title: "Story report" };
  // Each agent call's own event has a test of its own.
  expect(events.filter(({ kind }) => kind !== "agent-call-ended")).toEqual([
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

test("records a line in the ledger for every agent call, result retries and failed calls included, with the drain, the story and the step's settings", async () => {
  const ledger = new FakeLedger();

  await drain({
    config: configWith({
      steps: { ...DEFAULT_STEPS, implementer: IMPLEMENTER },
    }),
    tracker: new FakeTracker([
      feature([story(1, "ledger", "ready"), story(2, "report", "ready")]),
    ]),
    agentRunner: new FakeAgentRunner({
      ledger: {
        kind: "opens",
        implementer: agentCall("ledger", 1, noResult({ kind: "missing" })),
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
  expect(ledger.lines).toEqual([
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
      agentRunner: new FakeAgentRunner({
        ledger: { kind: "opens", implementer: first, retries: [retried] },
      }),
    },
    (event) => events.push(event),
  );

  const ledger = { id: "ledger", title: "Story ledger" };
  expect(
    events
      .filter(
        ({ kind }) => kind !== "drain-started" && !kind.startsWith("story-run"),
      )
      .map((event) => event.kind),
  ).toEqual([
    "step-started",
    "agent-call-ended",
    "result-retry-started",
    "agent-call-ended",
    "step-ended",
  ]);
  expect(events.filter(({ kind }) => kind === "agent-call-ended")).toEqual([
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
    agentRunner: new FakeAgentRunner({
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
  ]);
});

test.each([
  ["can't be written", new FakeLedger({ unwritable: "the disk is full" })],
  ["throws", new FakeLedger({ rejects: new Error("the disk is full") })],
])(
  "says, for each agent call, when the ledger %s, and drains the story all the same",
  async (_, ledger) => {
    const events: DrainFeatureEvent[] = [];

    const result = await drain(
      {
        agentRunner: new FakeAgentRunner({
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
      step: "implementer",
      reason: "the disk is full",
    };
    expect(events.filter(({ kind }) => kind === "ledger-not-written")).toEqual([
      notWritten,
      notWritten,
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
    agentRunner: new FakeAgentRunner({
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
    agentRunner: new FakeAgentRunner({ ledger: opens(implemented) }),
    storyRuns,
  });

  // The fake agent runner's session, for a call that gives none.
  const step = {
    step: "implementer",
    outcome: implemented,
    session: "session-ledger",
  } as const;
  expect(storyRuns.saves).toStrictEqual([
    LEDGER_RUN,
    { ...LEDGER_RUN, steps: [step] },
    {
      ...LEDGER_RUN,
      steps: [step],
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
    agentRunner: new FakeAgentRunner({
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
  expect(storyRuns.saves.map(({ steps }) => steps)).toStrictEqual([
    [],
    [step],
    [step],
  ]);
});

test("saves an implementer's failed agent call as its step, then the story run as needing a human", async () => {
  const storyRuns = new FakeStoryRunRepository();
  const failed = {
    kind: "failed",
    reason: "claude-code exited with code 1: Interrupted.",
  } as const;

  await drain({
    agentRunner: new FakeAgentRunner({ ledger: opens(failed) }),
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
      agentRunner: new FakeAgentRunner({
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
      agentRunner: new FakeAgentRunner({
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
    agentRunner: new FakeAgentRunner({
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
    save: "as it ends",
    from: 3,
    calls: ["opened", "implemented", "closed"],
    lines: ["returned"],
  },
])(
  "stops the drain with the error of a story run's save that fails $save, with its sandbox closed, its story in progress and its ledger lines written",
  async ({ from, calls, lines }) => {
    const error = new Error("ENOSPC: no space left on device, write");
    const ledgerStory = story(1, "ledger", "ready");
    const tracker = new FakeTracker([
      feature([ledgerStory, story(2, "report", "ready")]),
    ]);
    const agentRunner = new FakeAgentRunner({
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
  },
  {
    name: "had its status changed during the drain",
    implementer: done("Recorded every agent call."),
    dependencies: [],
    whileRunning: (tracker: FakeTracker, report: Story) => {
      tracker.setStatus(report.source, "draft");
    },
  },
  {
    name: "has a status that can't be written",
    implementer: done("Recorded every agent call."),
    dependencies: [],
    whileRunning: (tracker: FakeTracker, report: Story) => {
      tracker.remove(report.source);
    },
  },
])(
  "saves no story run for a story that $name, which is skipped",
  async ({ implementer, dependencies, whileRunning }) => {
    const report = story(2, "report", "ready", dependencies);
    const tracker = new FakeTracker([
      feature([story(1, "ledger", "ready"), report]),
    ]);
    const storyRuns = new FakeStoryRunRepository();

    const result = await drain({
      tracker,
      agentRunner: new FakeAgentRunner({
        ledger: opens(implementer, () => {
          whileRunning(tracker, report);
        }),
      }),
      storyRuns,
    });

    expect(result).toMatchObject({ skipped: [{ story: { id: "report" } }] });
    expect(storyRuns.saves.map(({ story: id }) => id)).toEqual([
      "ledger",
      "ledger",
      "ledger",
    ]);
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

/** An agent runner on which the ledger story drains. */
function ledgerDrains(): FakeAgentRunner {
  return new FakeAgentRunner({
    ledger: opens(done("Recorded every agent call.")),
  });
}

/**
 * A story whose sandbox opens and whose implementer ends this way, after
 * `whileRunning` runs.
 */
function opens(
  implementer:
    AgentCall<ImplementerResult> | AgentCallOutcome<ImplementerResult> | Error,
  whileRunning?: () => void,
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
    story: id,
    subject: `feat(${id}): drain ${id}`,
    summary,
  });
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
      ...deps,
    },
    onEvent,
  );
}

/**
 * A config source whose config is the fake's own, with each of these in
 * place of its default: every step's defaults, no setup, no fast check, and
 * the full check `tests`.
 */
function configWith(config: Partial<Config>): FakeConfigSource {
  return new FakeConfigSource({
    kind: "read",
    config: {
      checks: { fast: [], full: [{ name: "tests", command: "npm test" }] },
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
