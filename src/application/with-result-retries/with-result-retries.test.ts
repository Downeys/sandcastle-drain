import { expect, test } from "vitest";
import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../domain/agents/agent-call-outcome/types/result-problem.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { LimitRetry } from "../contracts/agent-runner/types/limit-retry.ts";
import type { ResultRetry } from "../contracts/agent-runner/types/result-retry.ts";
import { FakeClock } from "../contracts/clock/fakes/fake-clock.ts";
import { withResultRetries } from "./with-result-retries.ts";

test("gives back the first agent call's outcome and session when it returns a result, and runs no result retry", async () => {
  const { result, asked } = await retrying([
    call(1, { kind: "returned", result: "done", commits: 1 }, "session-1"),
  ]);

  expect(result).toEqual({
    outcome: { kind: "returned", result: "done", commits: 1 },
    session: "session-1",
  });
  expect(asked).toEqual([]);
});

test("runs a result retry for each missing or invalid result, resuming the session of the call before it, telling it what was wrong and how many retries are left after it", async () => {
  const { result, asked } = await retrying([
    call(1, noResult("session-1", MISSING, 1), "session-1"),
    call(2, noResult("session-2", NOT_JSON), "session-2"),
    call(3, { kind: "returned", result: "done", commits: 1 }, "session-3"),
  ]);

  expect(asked).toEqual([
    {
      kind: "result-retry",
      session: "session-1",
      problem: MISSING,
      retriesLeft: 1,
    },
    {
      kind: "result-retry",
      session: "session-2",
      problem: NOT_JSON,
      retriesLeft: 0,
    },
  ]);
  expect(result).toEqual({
    outcome: { kind: "returned", result: "done", commits: 2 },
    session: "session-3",
  });
});

test("gives up after 2 result retries, with the last call's missing result and the commits of every call", async () => {
  const { result, asked } = await retrying([
    call(1, noResult("session-1", MISSING, 1), "session-1"),
    call(2, noResult("session-2", MISSING, 1), "session-2"),
    call(3, noResult("session-3", NOT_JSON, 1), "session-3"),
  ]);

  expect(asked).toHaveLength(2);
  expect(result).toEqual({
    outcome: {
      kind: "no-result",
      problem: NOT_JSON,
      commits: 3,
      session: "session-3",
    },
    session: "session-3",
  });
});

test("runs no result retry after a call that failed, and gives back its failure as it came", async () => {
  const failed = {
    kind: "failed",
    reason: "claude-code exited with code 1",
  } as const;

  const { result, asked } = await retrying([
    call(1, noResult("session-1", MISSING, 1), "session-1"),
    call(2, failed),
  ]);

  expect(asked).toHaveLength(1);
  expect(result).toEqual({ outcome: failed });
});

test("reports each agent call as it ends, and each result retry before it starts, as events of its story's step", async () => {
  const first = call(1, noResult("session-1", MISSING), "session-1");
  const second = call(2, noResult("session-2", NOT_JSON), "session-2");
  const third = call(
    3,
    { kind: "returned", result: "done", commits: 0 },
    "session-3",
  );

  const { events } = await retrying([first, second, third]);

  expect(events).toEqual([
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      call: first,
    },
    {
      kind: "result-retry-started",
      story: LEDGER,
      step: "implementer",
      retry: 1,
      retries: 2,
      problem: MISSING,
    },
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      call: second,
    },
    {
      kind: "result-retry-started",
      story: LEDGER,
      step: "implementer",
      retry: 2,
      retries: 2,
      problem: NOT_JSON,
    },
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      call: third,
    },
  ]);
});

test("gives a result retry that the limit stops a limit retry, then runs the result retries that are left", async () => {
  const { result, asked } = await retrying([
    call(1, noResult("session-1", MISSING, 1), "session-1"),
    call(2, rateLimited("session-2", 1), "session-2"),
    call(3, noResult("session-3", NOT_JSON), "session-3"),
    call(4, { kind: "returned", result: "done", commits: 1 }, "session-4"),
  ]);

  expect(asked).toEqual([
    {
      kind: "result-retry",
      session: "session-1",
      problem: MISSING,
      retriesLeft: 1,
    },
    { kind: "limit-retry", session: "session-2" },
    {
      kind: "result-retry",
      session: "session-3",
      problem: NOT_JSON,
      retriesLeft: 0,
    },
  ]);
  expect(result).toEqual({
    outcome: { kind: "returned", result: "done", commits: 3 },
    session: "session-4",
  });
});

test("uses up no result retry on a first call that hits the limit", async () => {
  const { result, asked } = await retrying([
    call(1, rateLimited("session-1"), "session-1"),
    call(2, noResult("session-2", MISSING), "session-2"),
    call(3, noResult("session-3", MISSING), "session-3"),
    call(4, { kind: "returned", result: "done", commits: 0 }, "session-4"),
  ]);

  expect(asked.map(({ kind }) => kind)).toEqual([
    "limit-retry",
    "result-retry",
    "result-retry",
  ]);
  expect(result).toEqual({
    outcome: { kind: "returned", result: "done", commits: 0 },
    session: "session-4",
  });
});

/** The story whose implementer's calls these are. */
const LEDGER: StoryHeading = { id: "ledger", title: "Record each agent call" };

/** What the implementer's calls run with. */
const SETTINGS: StepSettings = {
  model: "claude-opus-5-5",
  effort: "high",
  compactAt: 200_000,
};

/** A reply with no result block. */
const MISSING: ResultProblem = { kind: "missing" };

/** A reply whose result block isn't JSON. */
const NOT_JSON: ResultProblem = {
  kind: "invalid-json",
  detail: "Unexpected token 'D', \"Done\" is not valid JSON",
  block: "Done",
};

/** The ledger's implementer's `n`th agent call, which came to this outcome. */
function call(
  n: number,
  outcome: AgentCallOutcome<string>,
  session?: string,
): AgentCall<string> {
  return {
    outcome,
    startedAt: `2026-12-14T10:3${n}:00.000Z`,
    durationMs: n * 1_000,
    compactions: 0,
    transcript: `ledger/${n}-implementer.transcript.jsonl`,
    ...(session === undefined ? {} : { session }),
  };
}

/** An agent call's outcome with no result, for this problem. */
function noResult(
  session: string,
  problem: ResultProblem,
  commits = 0,
): AgentCallOutcome<string> {
  return { kind: "no-result", problem, commits, session };
}

/** An agent call's outcome at the subscription limit, which has a reset. */
function rateLimited(session: string, commits = 0): AgentCallOutcome<string> {
  return {
    kind: "rate-limited",
    limit: { window: "five-hour", resetsAt: "2026-12-14T15:00:00.000Z" },
    commits,
    session,
  };
}

/**
 * Runs the first of these agent calls, as the ledger story's implementer's,
 * on a fake clock, then each next one as a retry, while it asks for one.
 * Gives back what it came to, each retry it asked for, and the events it
 * reported, in order.
 */
async function retrying(calls: readonly AgentCall<string>[]) {
  const [first, ...retries] = calls;
  if (first === undefined) throw new Error("The test scripts no call.");
  const asked: (ResultRetry | LimitRetry)[] = [];
  const events: DrainEvent[] = [];
  const result = await withResultRetries(
    () => Promise.resolve(first),
    (retry) => {
      asked.push(retry);
      const next = retries.shift();
      if (next === undefined) throw new Error("The test scripts no retry.");
      return Promise.resolve(next);
    },
    {
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      clock: new FakeClock({ start: "2026-12-14T10:40:00.000Z" }),
      onEvent: (event) => events.push(event),
    },
  );
  return { result, asked, events };
}
