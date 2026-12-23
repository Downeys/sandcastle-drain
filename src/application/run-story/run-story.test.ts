import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import type { Story } from "../../domain/work/story/story.ts";
import { FakeAgentRunner } from "../contracts/agent-runner/fakes/fake-agent-runner.ts";
import { FakeGit } from "../contracts/git/fakes/fake-git.ts";
import { agentCall } from "../fixtures/agent-call.ts";
import { callName } from "../fixtures/call-name.ts";
import { asks } from "../fixtures/asks.ts";
import { configWith } from "../fixtures/config-with.ts";
import { DEFECT } from "../fixtures/defect.ts";
import { done } from "../fixtures/done.ts";
import { failing } from "../fixtures/failing.ts";
import { FIXED } from "../fixtures/fixed.ts";
import { fixedIt } from "../fixtures/fixed-it.ts";
import { fixerCall } from "../fixtures/fixer-call.ts";
import { found } from "../fixtures/found.ts";
import { feature } from "../fixtures/feature.ts";
import { LEDGER } from "../fixtures/ledger.ts";
import { morningClock } from "../fixtures/morning-clock.ts";
import { noResult } from "../fixtures/no-result.ts";
import { opens } from "../fixtures/opens.ts";
import { PASSING } from "../fixtures/passing.ts";
import { polished } from "../fixtures/polished.ts";
import { QUIET_LENSES } from "../fixtures/quiet-lenses.ts";
import { quietRound } from "../fixtures/quiet-round.ts";
import { rateLimited } from "../fixtures/rate-limited.ts";
import { SESSION } from "../fixtures/session.ts";
import { story } from "../fixtures/story.ts";
import { storyRunStateInMemory } from "../fixtures/story-run-state-in-memory.ts";
import { TESTS_PASS } from "../fixtures/tests-pass.ts";
import { runStory } from "./run-story.ts";

test("runs the implementer's agent call, and each of its result retries, with the implementer's step settings from the config, and reports them as the step starts", async () => {
  const settings: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "max",
    maxTurns: 40,
    maxBudgetUsd: 2.5,
    compactAt: 250_000,
  };
  const { running, agentRunner, events } = storyRun({
    script: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }),
      retries: [
        noResult({ kind: "missing" }),
        done("Recorded every agent call."),
      ],
    },
    config: configWith({ steps: { ...DEFAULT_STEPS, implementer: settings } }),
  });

  await running;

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
    { kind: "step-started", story: HEADING, step: "implementer", settings },
  ]);
});

test("lands a drained story on the feature branch as one squash commit, and nothing of a story that needs a human", async () => {
  const git = new FakeGit();
  const main = git.tipOf("main");

  await storyRun({
    script: opens(
      done("Recorded every agent call.", "feat(ledger): record calls"),
    ),
    git,
  }).running;
  await storyRun({
    script: opens(asks("Which currency should totals use?")),
    of: story(2, "report", "ready"),
    git,
  }).running;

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

  const { outcome } = await storyRun({
    script: opens({
      kind: "out-of-step",
      reason:
        "the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
    }),
    git,
  }).running;

  expect(git.tipOf("feature/accounting")).toBe(tip);
  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "the implementer's work isn't all on the host: the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
  });
});

test("a story whose feature branch moved while it ran needs a human, and lands nothing", async () => {
  const git = new FakeGit();
  let moved: string | undefined;

  const { outcome } = await storyRun({
    script: opens(done("Recorded every agent call."), () => {
      moved = git.commit("feature/accounting", { "hotfix.txt": "1\n" });
    }),
    git,
  }).running;

  expect(git.tipOf("feature/accounting")).toBe(moved);
  expect(outcome).toEqual({
    kind: "needs-human",
    reason: "its work didn't land: feature/accounting moved while it ran",
  });
});

test("a story whose feature branch was checked out while it ran needs a human, who learns where", async () => {
  const git = new FakeGit();

  const { outcome } = await storyRun({
    script: opens(done("Recorded every agent call."), () => {
      git.checkOut("feature/accounting", "/work/accounting");
    }),
    git,
  }).running;

  expect(git.tipOf("feature/accounting")).toBe(git.tipOf("main"));
  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "its work didn't land: feature/accounting is checked out in /work/accounting",
  });
});

test("keeps a story's earlier story branch as its first attempt, and starts the story on a fresh branch from the feature branch's tip", async () => {
  const git = new FakeGit();
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "1\n",
  });
  const main = git.tipOf("main");

  const { running, agentRunner } = storyRun({ script: LEDGER_DRAINS, git });
  const { outcome } = await running;

  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBe(earlier);
  expect(git.tipOf("story/accounting/ledger")).toBe(main);
  expect(agentRunner.calls[0]).toEqual({
    kind: "opened",
    story: "ledger",
    branch: "story/accounting/ledger",
  });
  expect(outcome.kind).toBe("drained");
});

test("keeps a story's earlier story branch as its next attempt when earlier attempts are kept already", async () => {
  const git = new FakeGit();
  const first = git.commit("story/accounting/ledger-attempt-1", {
    "ledger.txt": "1\n",
  });
  const second = git.commit("story/accounting/ledger", { "ledger.txt": "2\n" });

  await storyRun({ script: LEDGER_DRAINS, git }).running;

  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBe(first);
  expect(git.tipOf("story/accounting/ledger-attempt-2")).toBe(second);
});

test("a story whose earlier story branch is checked out needs a human, who learns where, and its branch is left as it was", async () => {
  const git = new FakeGit();
  const earlier = git.commit("story/accounting/ledger", {
    "ledger.txt": "1\n",
  });
  git.checkOut("story/accounting/ledger", "/work/ledger");

  const { running, agentRunner } = storyRun({ script: LEDGER_DRAINS, git });
  const { outcome } = await running;

  expect(git.tipOf("story/accounting/ledger")).toBe(earlier);
  expect(git.tipOf("story/accounting/ledger-attempt-1")).toBeUndefined();
  expect(agentRunner.calls).toEqual([]);
  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "its earlier story branch, story/accounting/ledger, is checked out in /work/ledger",
  });
});

test("a story whose sandbox doesn't open needs a human, who gets the reason", async () => {
  const { running, agentRunner } = storyRun({
    script: {
      kind: "unavailable",
      reason: "story/accounting/ledger is checked out in another worktree",
    },
  });
  const { outcome } = await running;

  expect(agentRunner.calls).toEqual([]);
  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "its sandbox didn't open: story/accounting/ledger is checked out in another worktree",
  });
});

test("tells the implementer its feature, its story, the stories drained before it, and the config's fast checks, in order", async () => {
  const fast = [
    { name: "lint", command: "npm run lint" },
    { name: "unit-tests", command: "npm test -- --project unit" },
  ];
  const drainedStories = [
    { title: "Story budget", summary: "Set a budget per feature." },
  ];

  const { running, agentRunner } = storyRun({
    script: LEDGER_DRAINS,
    config: configWith({
      checks: { fast, full: [{ name: "tests", command: "npm test" }] },
    }),
    drainedStories,
  });
  await running;

  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "implemented" ? [call.input] : [],
    ),
  ).toEqual([
    {
      feature: { title: "Accounting", description: "Keep count." },
      story: LEDGER,
      drainedStories,
      fastChecks: fast,
    },
  ]);
});

test("runs the config's setup in a story's sandbox once, before its implementer, and reports how it went", async () => {
  const { running, agentRunner, events } = storyRun({
    script: {
      ...LEDGER_DRAINS,
      checks: { setup: { exitCode: 0, output: "added 12 packages\n" } },
    },
    config: configWith({ setup: "npm ci" }),
  });
  await running;

  expect(
    agentRunner.calls
      .map(({ kind }) => kind)
      .filter((kind) => kind !== "check-ran"),
  ).toEqual([
    "opened",
    "setup-ran",
    "implemented",
    ...quietReview(3).calls,
    "closed",
  ]);
  expect(agentRunner.calls[1]).toEqual({
    kind: "setup-ran",
    story: "ledger",
    command: "npm ci",
  });
  expect(events.filter(({ kind }) => kind === "setup-ended")).toEqual([
    {
      kind: "setup-ended",
      story: HEADING,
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
  const { running, agentRunner, events } = storyRun({ script: LEDGER_DRAINS });
  await running;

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
    const { running, agentRunner, state } = storyRun({
      script: {
        ...LEDGER_DRAINS,
        checks: { setup: { exitCode: 254, output } },
      },
      config: configWith({ setup: "npm ci" }),
    });
    const { outcome } = await running;

    expect(outcome).toEqual({ kind: "needs-human", reason });
    expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
      "opened",
      "setup-ran",
      "closed",
    ]);
    expect(state.steps()).toEqual([]);
  },
);

test("runs no full check when the implementer isn't done", async () => {
  const { running, agentRunner } = storyRun({
    script: opens(asks("Which file should the ledger go in?")),
  });
  await running;

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "closed",
  ]);
});

test("closes a story's sandbox after its implementer, its full checks and its review round", async () => {
  const { running, agentRunner } = storyRun({ script: LEDGER_DRAINS });
  await running;

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "check-ran",
    ...quietReview(3).calls,
    "closed",
  ]);
});

test("runs no review round for a story whose fix loop needs a human", async () => {
  const { running, agentRunner } = storyRun({
    script: {
      ...LEDGER_DRAINS,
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
  const { outcome } = await running;

  expect(agentRunner.calls.map(callName)).toEqual([
    "opened",
    "implemented",
    "full tests",
    "fixed",
    "full tests",
    "closed",
  ]);
  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "the fixer's run 1 left the full checks failing the same way: tests",
  });
});

test("starts a fresh fix loop after the polish: a new fixer session, with its own 5 runs, and its full checks' rounds from 0", async () => {
  const { running, agentRunner, events, state } = storyRun({
    script: {
      ...LEDGER_DRAINS,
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
      fixer: [fixerCall(2, FIXED, "fixer-session-1"), FIXED],
      lenses: { security: [found(DEFECT)] },
      polisher: [polished([fixedIt(DEFECT)])],
    },
  });
  const { outcome } = await running;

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
    state
      .steps()
      .map((step) =>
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
  expect(outcome).toMatchObject({ kind: "drained" });
});

test("closes a story's sandbox when its implementer throws, and throws its error", async () => {
  const error = new Error("The sandbox's disk is full.");

  const { running, agentRunner } = storyRun({ script: opens(error) });

  await expect(running).rejects.toBe(error);
  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "closed",
  ]);
});

test("retries an implementer's missing result in its session, and drains the story with the commits of every agent call", async () => {
  const { running, agentRunner } = storyRun({
    script: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }, 1),
      retries: [{ ...done("Recorded every agent call."), commits: 0 }],
    },
  });
  const { outcome } = await running;

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "retried",
    "check-ran",
    ...quietReview(4).calls,
    "closed",
  ]);
  expect(agentRunner.calls[2]).toEqual({
    kind: "retried",
    story: "ledger",
    retry: {
      kind: "result-retry",
      session: SESSION,
      problem: { kind: "missing" },
      retriesLeft: 1,
    },
    settings: DEFAULT_STEPS.implementer,
  });
  expect(outcome).toEqual({
    kind: "drained",
    summary: "Recorded every agent call.",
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

  const { running, agentRunner } = storyRun({
    script: {
      kind: "opens",
      implementer: missing,
      retries: [notJson, wrongShape],
    },
  });
  const { outcome } = await running;

  expect(
    agentRunner.calls.flatMap((call) =>
      call.kind === "retried" ? [call.retry] : [],
    ),
  ).toEqual([
    {
      kind: "result-retry",
      session: SESSION,
      problem: missing.problem,
      retriesLeft: 1,
    },
    {
      kind: "result-retry",
      session: SESSION,
      problem: notJson.problem,
      retriesLeft: 0,
    },
  ]);
  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "the implementer's result doesn't match its schema: ✖ Invalid input → at summary",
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
    const { running, agentRunner } = storyRun({
      script: {
        kind: "opens",
        implementer: noResult({ kind: "missing" }),
        retries: [retry],
      },
    });
    const { outcome } = await running;

    expect(
      agentRunner.calls.filter((call) => call.kind === "retried"),
    ).toHaveLength(1);
    expect(outcome).toEqual({ kind: "needs-human", reason });
  },
);

test("a story whose implementer is done, with no commit in any of its agent calls, needs a human", async () => {
  const { outcome } = await storyRun({
    script: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }, 0),
      retries: [{ ...done("Recorded every agent call."), commits: 0 }],
    },
  }).running;

  expect(outcome).toEqual({
    kind: "needs-human",
    reason:
      "the implementer said it was done, but no commit reached its story branch",
  });
});

test("closes a story's sandbox when a result retry throws, and throws its error", async () => {
  const error = new Error("The sandbox's disk is full.");

  const { running, agentRunner } = storyRun({
    script: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }),
      retries: [error],
    },
  });

  await expect(running).rejects.toBe(error);
  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "retried",
    "closed",
  ]);
});

test("reports each result retry as it starts, and the step's end with the commits of all its agent calls", async () => {
  const retried = { ...done("Recorded every agent call."), commits: 0 };

  const { running, events } = storyRun({
    script: {
      kind: "opens",
      implementer: noResult({ kind: "missing" }, 2),
      retries: [retried],
    },
  });
  await running;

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
      story: HEADING,
      step: "implementer",
      settings: DEFAULT_STEPS.implementer,
    },
    {
      kind: "result-retry-started",
      story: HEADING,
      step: "implementer",
      retry: 1,
      retries: 2,
      problem: { kind: "missing" },
    },
    {
      kind: "step-ended",
      story: HEADING,
      step: "implementer",
      call: { ...retried, commits: 2 },
    },
  ]);
});

test("reports each agent call as it ends, result retries included, with the step's settings, before the step ends", async () => {
  const settings: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "max",
    maxTurns: 40,
    compactAt: 250_000,
  };
  const first = agentCall("ledger", 1, noResult({ kind: "missing" }));
  const retried = agentCall("ledger", 2, done("Recorded every agent call."));

  const { running, events } = storyRun({
    script: { kind: "opens", implementer: first, retries: [retried] },
    config: configWith({ steps: { ...DEFAULT_STEPS, implementer: settings } }),
  });
  await running;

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
      story: HEADING,
      step: "implementer",
      settings,
      call: first,
    },
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "implementer",
      settings,
      call: retried,
    },
  ]);
});

test("saves the implementer's step once, after its result retries, with the commits of every agent call and the session of the last", async () => {
  const retried = { ...done("Recorded every agent call."), commits: 0 };
  // A session apart from the first call's, so the test tells them apart.
  const later = "5e55a0b1-1ed9-4c4e-8f00-000000000002";

  const { running, state } = storyRun({
    script: {
      kind: "opens",
      implementer: {
        ...agentCall("ledger", 1, noResult({ kind: "missing" }, 1)),
        session: SESSION,
      },
      retries: [{ ...agentCall("ledger", 2, retried), session: later }],
    },
  });
  await running;

  expect(state.steps()).toStrictEqual([
    {
      step: "implementer",
      outcome: { ...retried, commits: 1 },
      session: later,
    },
    TESTS_PASS,
    quietReview(4).step,
  ]);
});

test("waits out the subscription limit when the implementer commits, then hits it, and drains the story once its limit retry is done, with the commit of the call the limit stopped", async () => {
  const retried = { ...done("Recorded every agent call."), commits: 0 };
  const later = "5e55a0b1-1ed9-4c4e-8f00-000000000002";

  const { running, agentRunner, state } = storyRun({
    script: {
      kind: "opens",
      implementer: rateLimited(1),
      retries: [{ ...agentCall("ledger", 2, retried), session: later }],
    },
  });
  const { outcome } = await running;

  expect(agentRunner.calls.map(({ kind }) => kind)).toEqual([
    "opened",
    "implemented",
    "retried",
    "check-ran",
    ...quietReview(4).calls,
    "closed",
  ]);
  expect(agentRunner.calls[2]).toEqual({
    kind: "retried",
    story: "ledger",
    retry: { kind: "limit-retry", session: SESSION },
    settings: DEFAULT_STEPS.implementer,
  });
  expect(outcome).toEqual({
    kind: "drained",
    summary: "Recorded every agent call.",
  });
  expect(state.steps()[0]).toStrictEqual({
    step: "implementer",
    outcome: { ...retried, commits: 1 },
    session: later,
  });
});

/** The ledger story's heading, which its events carry. */
const HEADING = { id: "ledger", title: "Story ledger" };

/** Any commit's id. */
const ANY_COMMIT: unknown = expect.any(String);

/** The ledger story's sandbox, whose implementer is done. */
const LEDGER_DRAINS = opens(done("Recorded every agent call."));

/**
 * The ledger story's quiet review round under the fake config's defaults,
 * whose lenses' agent calls are its sandbox's runs `from` to `from + 2`.
 */
function quietReview(from: number) {
  return quietRound({
    heading: HEADING,
    sandbox: "ledger",
    from,
    uiUx: "no-ui-globs",
    head: ANY_COMMIT,
  });
}

/**
 * Starts a story run of the ledger story, unless the test names another, on
 * its story branch, cut from the accounting feature branch, which is cut
 * from main unless the test's git has it. Its sandbox replays this script,
 * under the fake config's defaults unless the test gives its own, and its
 * implementer is told no story drained before it unless the test names
 * some. Gives back the run as it goes, the agent runner, its events, and its
 * state.
 */
function storyRun({
  script,
  of = LEDGER,
  git = new FakeGit(),
  config = configWith({}),
  drainedStories = [],
}: {
  readonly script: ConstructorParameters<typeof FakeAgentRunner>[0][string];
  readonly of?: Story;
  readonly git?: FakeGit;
  readonly config?: Config;
  readonly drainedStories?: Parameters<typeof runStory>[2]["drainedStories"];
}) {
  const agentRunner = new FakeAgentRunner({ [of.id]: script });
  const state = storyRunStateInMemory();
  const events: DrainEvent[] = [];
  const running = git.createBranch("feature/accounting", "main").then(() =>
    runStory(of, `story/accounting/${of.id}`, {
      feature: feature([of]),
      featureBranch: "feature/accounting",
      drainedStories,
      config,
      git,
      agentRunner,
      state,
      clock: morningClock(),
      onEvent: (event) => events.push(event),
    }),
  );
  return { running, agentRunner, events, state };
}
