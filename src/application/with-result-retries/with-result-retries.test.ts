import { expect, test } from "vitest";
import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../domain/agents/agent-call-outcome/types/result-problem.ts";
import type { ResultRetry } from "../contracts/agent-runner/types/result-retry.ts";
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
    { session: "session-1", problem: MISSING, retriesLeft: 1 },
    { session: "session-2", problem: NOT_JSON, retriesLeft: 0 },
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

test("hears of each agent call as it ends, and of each result retry before it starts", async () => {
  const { heard } = await retrying([
    call(1, noResult("session-1", MISSING), "session-1"),
    call(2, noResult("session-2", NOT_JSON), "session-2"),
    call(3, { kind: "returned", result: "done", commits: 0 }, "session-3"),
  ]);

  expect(heard).toEqual([
    "call ledger/1-implementer.transcript.jsonl",
    "retry 1 missing",
    "call ledger/2-implementer.transcript.jsonl",
    "retry 2 invalid-json",
    "call ledger/3-implementer.transcript.jsonl",
  ]);
});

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

/**
 * Runs the first of these agent calls, then each next one as a result
 * retry, while it asks for one. Gives back what it came to, each retry it
 * asked for, and what `onCall` and `onRetry` heard, in order.
 */
async function retrying(calls: readonly AgentCall<string>[]) {
  const [first, ...retries] = calls;
  if (first === undefined) throw new Error("The test scripts no call.");
  const asked: ResultRetry[] = [];
  const heard: string[] = [];
  const result = await withResultRetries(
    () => Promise.resolve(first),
    (retry) => {
      asked.push(retry);
      const next = retries.shift();
      if (next === undefined) throw new Error("The test scripts no retry.");
      return Promise.resolve(next);
    },
    {
      onCall: ({ transcript }) => heard.push(`call ${transcript}`),
      onRetry: (number, problem) =>
        heard.push(`retry ${number} ${problem.kind}`),
    },
  );
  return { result, asked, heard };
}
