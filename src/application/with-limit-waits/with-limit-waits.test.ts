import { expect, test } from "vitest";
import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../../domain/agents/agent-call-outcome/types/result-problem.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { SubscriptionLimit } from "../../domain/agents/subscription-limit/subscription-limit.ts";
import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { LimitRetry } from "../contracts/agent-runner/types/limit-retry.ts";
import { FakeClock } from "../contracts/clock/fakes/fake-clock.ts";
import { withLimitWaits } from "./with-limit-waits.ts";

/** The story whose implementer's calls these are. */
const LEDGER: StoryHeading = { id: "ledger", title: "Record each agent call" };

/** What the implementer's calls run with. */
const SETTINGS: StepSettings = {
  model: "claude-opus-5-5",
  effort: "high",
  compactAt: 200_000,
};

/** When the clock starts: 4 h 20 min before the five-hour window resets. */
const START = "2026-12-14T10:40:00.000Z";

/** The five-hour window, which resets at 15:00. */
const FIVE_HOUR: SubscriptionLimit = {
  window: "five-hour",
  resetsAt: "2026-12-14T15:00:00.000Z",
};

test("waits until 10 s after the limit resets, then runs a limit retry that resumes the interrupted call's session", async () => {
  const { result, asked, waits } = await waiting([
    call(1, rateLimited(FIVE_HOUR, "session-1"), "session-1"),
    call(2, { kind: "returned", result: "done", commits: 0 }, "session-2"),
  ]);

  expect(waits).toEqual([new Date("2026-12-14T15:00:10.000Z")]);
  expect(asked).toEqual([{ kind: "limit-retry", session: "session-1" }]);
  expect(result).toEqual({
    outcome: { kind: "returned", result: "done", commits: 0 },
    session: "session-2",
  });
});

test("reports each agent call as it ends, each wait as it starts, with how long it lasts, and each limit retry before it starts, as events of its story's step", async () => {
  const first = call(1, rateLimited(FIVE_HOUR, "session-1"), "session-1");
  const second = call(
    2,
    { kind: "returned", result: "done", commits: 0 },
    "session-2",
  );

  const { events } = await waiting([first, second]);

  expect(events).toEqual([
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      call: first,
    },
    {
      kind: "limit-wait-started",
      story: LEDGER,
      step: "implementer",
      limit: FIVE_HOUR,
      until: "2026-12-14T15:00:10.000Z",
      waitMs: 15_610_000,
    },
    { kind: "limit-retry-started", story: LEDGER, step: "implementer" },
    {
      kind: "agent-call-ended",
      story: LEDGER,
      step: "implementer",
      settings: SETTINGS,
      call: second,
    },
  ]);
});

test("gives back the last call's outcome with the commits of every call, those of the calls that hit the limit included", async () => {
  const { result } = await waiting([
    call(1, rateLimited(FIVE_HOUR, "session-1", 2), "session-1"),
    call(2, rateLimited(FIVE_HOUR, "session-2", 1), "session-2"),
    call(3, noResult("session-3", 1), "session-3"),
  ]);

  expect(result).toEqual({
    outcome: {
      kind: "no-result",
      problem: MISSING,
      commits: 4,
      session: "session-3",
    },
    session: "session-3",
  });
});

test.each([
  {
    name: "no reset time",
    limit: undefined,
    session: "session-1",
    reason: "it hit the subscription limit, and its stream gave no reset time",
  },
  {
    name: "no session to resume",
    limit: FIVE_HOUR,
    session: undefined,
    reason:
      "it hit the subscription limit, and its stream gave no session to resume",
  },
])(
  "gives up on a call that hit the limit, its stream giving $name, as failed, and neither waits nor retries",
  async ({ limit, session, reason }) => {
    const first = call(1, rateLimited(limit, session, 1), session);

    const { result, asked, waits, events } = await waiting([first]);

    expect(result).toEqual({
      outcome: { kind: "failed", reason },
      ...(session === undefined ? {} : { session }),
    });
    expect(waits).toEqual([]);
    expect(asked).toEqual([]);
    expect(events).toEqual([
      {
        kind: "agent-call-ended",
        story: LEDGER,
        step: "implementer",
        settings: SETTINGS,
        call: first,
      },
    ]);
  },
);

test("gives up as failed when the 5th limit retry hits the limit again, after 5 waits", async () => {
  const hits = [1, 2, 3, 4, 5, 6].map((n) =>
    call(n, rateLimited(FIVE_HOUR, `session-${n}`), `session-${n}`),
  );

  const { result, asked, waits } = await waiting(hits);

  expect(asked).toHaveLength(5);
  expect(waits).toHaveLength(5);
  expect(result).toEqual({
    outcome: {
      kind: "failed",
      reason: "it hit the subscription limit again after 5 limit retries",
    },
    session: "session-6",
  });
});

test("waits no time when the limit reset a margin ago, but still waits until then", async () => {
  const { waits, events } = await waiting(
    [
      call(1, rateLimited(FIVE_HOUR, "session-1"), "session-1"),
      call(2, { kind: "returned", result: "done", commits: 0 }, "session-2"),
    ],
    { start: "2026-12-14T15:02:00.000Z" },
  );

  expect(waits).toEqual([new Date("2026-12-14T15:00:10.000Z")]);
  expect(events).toContainEqual(
    expect.objectContaining({ kind: "limit-wait-started", waitMs: 0 }),
  );
});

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

/** A reply with no result block. */
const MISSING: ResultProblem = { kind: "missing" };

/** An agent call's outcome with no result block. */
function noResult(session: string, commits = 0): AgentCallOutcome<string> {
  return { kind: "no-result", problem: MISSING, commits, session };
}

/** An agent call's outcome at the subscription limit. */
function rateLimited(
  limit: SubscriptionLimit | undefined,
  session: string | undefined,
  commits = 0,
): AgentCallOutcome<string> {
  return {
    kind: "rate-limited",
    ...(limit === undefined ? {} : { limit }),
    commits,
    ...(session === undefined ? {} : { session }),
  };
}

/**
 * Runs the first of these agent calls, as the ledger story's implementer's,
 * on a fake clock from `START`, then each next one as a limit retry, while it
 * asks for one. Gives back what it came to, each retry it asked for, the
 * times it waited until, and the events it reported, in order.
 */
async function waiting(
  calls: readonly AgentCall<string>[],
  { start = START }: { readonly start?: string } = {},
) {
  const [first, ...retries] = calls;
  if (first === undefined) throw new Error("The test scripts no call.");
  const clock = new FakeClock({ start });
  const asked: LimitRetry[] = [];
  const events: DrainEvent[] = [];
  const result = await withLimitWaits(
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
      clock,
      onEvent: (event) => events.push(event),
    },
  );
  return { result, asked, waits: clock.waits, events };
}
