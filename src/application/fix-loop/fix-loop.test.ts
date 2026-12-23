import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { Check } from "../../domain/checks/check/check.ts";
import type { CompletedStep } from "../../domain/drains/story-run/types/completed-step.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import { fakeStorySandbox } from "../contracts/agent-runner/fakes/fake-story-sandbox.ts";
import { callName } from "../fixtures/call-name.ts";
import { failing } from "../fixtures/failing.ts";
import { FIXED } from "../fixtures/fixed.ts";
import { FIVE_HOUR_LIMIT } from "../fixtures/five-hour-limit.ts";
import { fixerCall } from "../fixtures/fixer-call.ts";
import { LEDGER } from "../fixtures/ledger.ts";
import { LEDGER_SANDBOX } from "../fixtures/ledger-sandbox.ts";
import { morningClock } from "../fixtures/morning-clock.ts";
import { PASSING } from "../fixtures/passing.ts";
import { rateLimited } from "../fixtures/rate-limited.ts";
import { storyRunStateInMemory } from "../fixtures/story-run-state-in-memory.ts";
import { TESTS } from "../fixtures/tests.ts";
import { TESTS_PASS } from "../fixtures/tests-pass.ts";
import { TYPES } from "../fixtures/types.ts";
import { fixLoop } from "./fix-loop.ts";

test("runs every full check, in order, and is green without the fixer when they pass", async () => {
  const { result, calls } = await loop({}, { fullChecks: [TYPES, TESTS] });

  expect(calls.map(callName)).toEqual(["opened", "full types", "full tests"]);
  expect(result).toEqual({
    kind: "green",
    latest: [
      expect.objectContaining({ check: TYPES, log: "ledger/1-full-types.log" }),
      expect.objectContaining({ check: TESTS, log: "ledger/2-full-tests.log" }),
    ],
  });
});

test("runs the fixer with its step settings when a full check fails, telling it the story, the full checks and the failing runs, and is green once they pass", async () => {
  const fixer: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "medium",
    maxTurns: 60,
    compactAt: 150_000,
  };

  const { result, calls } = await loop(
    {
      checks: {
        checks: { tests: [failing(1, "FAIL ledger.test.ts\n"), PASSING] },
      },
      fixer: [FIXED],
    },
    { fullChecks: [TYPES, TESTS], settings: fixer },
  );

  expect(calls.map(callName)).toEqual([
    "opened",
    "full types",
    "full tests",
    "fixed",
    "full types",
    "full tests",
  ]);
  expect(calls.find(({ kind }) => kind === "fixed")).toEqual({
    kind: "fixed",
    story: "ledger",
    input: {
      story: LEDGER,
      fullChecks: [TYPES, TESTS],
      failing: [
        {
          check: TESTS,
          tier: "full",
          startedAt: "2026-12-14T10:32:07.000Z",
          durationMs: 1_000,
          outcome: { kind: "failed", exitCode: 1 },
          output: "FAIL ledger.test.ts\n",
          log: "ledger/2-full-tests.log",
        },
      ],
    },
    settings: fixer,
  });
  expect(result).toMatchObject({ kind: "green" });
});

test("resumes the previous fixer call's session in each later round, telling it the runs that fail now", async () => {
  const { calls } = await loop({
    checks: {
      checks: {
        tests: [failing(1, "FAIL one\n"), failing(1, "FAIL two\n"), PASSING],
      },
    },
    fixer: [
      fixerCall(2, FIXED, "fixer-session-1"),
      fixerCall(4, FIXED, "fixer-session-2"),
    ],
  });

  const resumed = calls.flatMap((call) =>
    call.kind === "fixer-resumed" ? [call.resume] : [],
  );
  expect(calls.map(callName)).toEqual([
    "opened",
    "full tests",
    "fixed",
    "full tests",
    "fixer-resumed",
    "full tests",
  ]);
  expect(resumed).toEqual([
    {
      session: "fixer-session-1",
      failing: [
        expect.objectContaining({
          output: "FAIL two\n",
          log: "ledger/3-full-tests.log",
        }),
      ],
    },
  ]);
});

test("waits out the subscription limit when a fixer call hits it, then resumes its session with a limit retry, runs the checks again, and resumes the limit retry's session in the next round", async () => {
  const { calls, waits, events, steps } = await loop({
    checks: {
      checks: {
        tests: [failing(1, "FAIL one\n"), failing(1, "FAIL two\n"), PASSING],
      },
    },
    fixer: [
      fixerCall(2, rateLimited(1, "fixer-session-1"), "fixer-session-1"),
      fixerCall(3, FIXED, "fixer-session-2"),
      fixerCall(5, FIXED, "fixer-session-3"),
    ],
  });

  expect(calls.map(callName)).toEqual([
    "opened",
    "full tests",
    "fixed",
    "fixer-retried",
    "full tests",
    "fixer-resumed",
    "full tests",
  ]);
  expect(
    calls.flatMap((call) =>
      call.kind === "fixer-retried" ? [call.retry] : [],
    ),
  ).toEqual([{ kind: "limit-retry", session: "fixer-session-1" }]);
  expect(
    calls.flatMap((call) =>
      call.kind === "fixer-resumed" ? [call.resume.session] : [],
    ),
  ).toEqual(["fixer-session-2"]);
  expect(waits).toEqual([new Date("2026-12-14T15:00:10.000Z")]);
  expect(
    events
      .filter(({ kind }) => kind !== "check-run-ended")
      .slice(0, 6)
      .map(({ kind }) => kind),
  ).toEqual([
    "step-started",
    "agent-call-ended",
    "limit-wait-started",
    "limit-retry-started",
    "agent-call-ended",
    "step-ended",
  ]);
  expect(events).toContainEqual({
    kind: "limit-wait-started",
    story: HEADING,
    step: "fixer",
    limit: FIVE_HOUR_LIMIT,
    until: "2026-12-14T15:00:10.000Z",
    waitMs: 16_210_000,
  });
  expect(steps[1]).toEqual({
    step: "fixer",
    round: 1,
    outcome: { ...FIXED, commits: 2 },
    session: "fixer-session-2",
  });
});

test("runs a fresh fixer call after one that reported no session", async () => {
  const { calls } = await loop({
    checks: {
      checks: {
        tests: [failing(1, "FAIL one\n"), failing(1, "FAIL two\n"), PASSING],
      },
    },
    fixer: [fixerCall(2, FIXED), FIXED],
  });

  expect(
    calls
      .map(({ kind }) => kind)
      .filter((kind) => kind === "fixed" || kind === "fixer-resumed"),
  ).toEqual(["fixed", "fixed"]);
});

test("needs a human, who learns which checks, when the full checks fail the same way after a fixer call", async () => {
  const { result, calls } = await loop(
    {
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
    { fullChecks: [TYPES, TESTS] },
  );

  expect(result).toEqual({
    kind: "needs-human",
    reason:
      "the fixer's run 1 left the full checks failing the same way: types and tests",
  });
  expect(calls.map(callName).at(-1)).toBe("full tests");
});

test("needs a human when the full checks still fail after the fixer's 5 runs, after 6 rounds of checks", async () => {
  const { result, calls } = await loop({
    checks: {
      checks: {
        tests: [1, 2, 3, 4, 5, 6].map((n) => failing(1, `FAIL ${n}\n`)),
      },
    },
    fixer: [FIXED, FIXED, FIXED, FIXED, FIXED],
  });

  const kinds = calls.map(({ kind }) => kind);
  expect({
    checks: kinds.filter((kind) => kind === "check-ran").length,
    fixerCalls: kinds.filter(
      (kind) => kind === "fixed" || kind === "fixer-resumed",
    ).length,
  }).toEqual({ checks: 6, fixerCalls: 5 });
  expect(result).toEqual({
    kind: "needs-human",
    reason: "the full checks still fail after the fixer's 5 runs: tests",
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
  "needs a human, who learns why, when the fixer's agent call %s, and runs no check after it",
  async (_, outcome, reason) => {
    const { result, calls } = await loop({
      checks: { checks: { tests: [failing(1, "FAIL one\n")] } },
      fixer: [outcome],
    });

    expect(calls.map(callName)).toEqual(["opened", "full tests", "fixed"]);
    expect(result).toEqual({ kind: "needs-human", reason });
  },
);

test("reports each check run as it ends, and the fixer's step as it starts and ends, with its run among the fixer's 5", async () => {
  const { events } = await loop(FIXED_IN_ONE_ROUND);

  expect(
    events.map((event) =>
      event.kind === "check-run-ended"
        ? `${event.kind} ${event.run.check.name}`
        : `${event.kind} ${"step" in event ? event.step : ""}`,
    ),
  ).toEqual([
    "check-run-ended tests",
    "step-started fixer",
    "agent-call-ended fixer",
    "step-ended fixer",
    "check-run-ended tests",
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
      story: HEADING,
      step: "fixer",
      settings: DEFAULT_STEPS.fixer,
      run: { number: 1, of: 5 },
    },
    { kind: "step-ended", story: HEADING, step: "fixer", call: FIXED },
  ]);
  expect(events[0]).toEqual({
    kind: "check-run-ended",
    story: HEADING,
    run: {
      check: TESTS,
      tier: "full",
      startedAt: "2026-12-14T10:32:07.000Z",
      durationMs: 1_000,
      outcome: { kind: "failed", exitCode: 1 },
      output: "FAIL ledger.test.ts\n  1 failed in 12ms\n",
      log: "ledger/1-full-tests.log",
    },
  });
});

test("saves each round of the full checks, with its failure fingerprint, and each fixer call, with its session, as each completes", async () => {
  const { steps } = await loop(FIXED_IN_ONE_ROUND);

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
  expect(steps).toStrictEqual([failed, fixed, { ...TESTS_PASS, round: 1 }]);
});

/** The ledger story's heading, which its events carry. */
const HEADING = { id: "ledger", title: "Story ledger" };

/** A sandbox where `tests` fails, the fixer commits a fix, and `tests` passes. */
const FIXED_IN_ONE_ROUND: Parameters<typeof fakeStorySandbox>[0] = {
  checks: {
    checks: {
      tests: [failing(1, "FAIL ledger.test.ts\n  1 failed in 12ms\n"), PASSING],
    },
  },
  fixer: [FIXED],
};

/**
 * Runs the fix loop on the ledger story in its sandbox, which replays this
 * script, on a fake clock, with the fixer's default step settings and the
 * full check `tests`, unless the test gives its own. Gives back what it
 * came to, the sandbox's calls, its events, the steps it saved, and the
 * times it waited until.
 */
async function loop(
  script: Parameters<typeof fakeStorySandbox>[0],
  {
    fullChecks = [TESTS],
    settings = DEFAULT_STEPS.fixer,
  }: {
    readonly fullChecks?: readonly Check[];
    readonly settings?: StepSettings;
  } = {},
) {
  const { sandbox, runner } = await fakeStorySandbox(script, LEDGER_SANDBOX);
  const state = storyRunStateInMemory();
  const clock = morningClock();
  const events: DrainEvent[] = [];
  const result = await fixLoop(sandbox, {
    work: { story: LEDGER },
    fullChecks,
    settings,
    state,
    clock,
    onEvent: (event) => events.push(event),
  });
  return {
    result,
    calls: runner.calls,
    events,
    steps: state.steps(),
    waits: clock.waits,
  };
}
