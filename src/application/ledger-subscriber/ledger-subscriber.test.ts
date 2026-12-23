import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { expect, test } from "vitest";
import type { LedgerLine } from "../../domain/accounting/ledger-line/ledger-line.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import { FakeLedger } from "../contracts/ledger/fakes/fake-ledger.ts";
import { agentCall } from "../fixtures/agent-call.ts";
import { done } from "../fixtures/done.ts";
import { FIXED } from "../fixtures/fixed.ts";
import { fixerCall } from "../fixtures/fixer-call.ts";
import { noResult } from "../fixtures/no-result.ts";
import { PASSED_RUN } from "../fixtures/passed-run.ts";
import { TESTS } from "../fixtures/tests.ts";
import { ledgerSubscriber } from "./ledger-subscriber.ts";

test("records a line in the ledger for a lens's agent call, with the lens's step settings", async () => {
  const { lines } = await recorded([
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "security",
      settings: SETTINGS,
      call: {
        outcome: {
          kind: "returned",
          result: { findings: [], earlier: [] },
          commits: 0,
        },
        startedAt: "2026-12-14T10:34:00.000Z",
        durationMs: 4_000,
        compactions: 0,
        transcript: "ledger/4-security.transcript.jsonl",
      },
    },
  ]);

  expect(lines).toEqual([
    {
      kind: "agent-call",
      drain: "2026-12-14T103205Z",
      feature: "accounting",
      story: "ledger",
      step: "security",
      model: "claude-sonnet-5-5",
      effort: "max",
      label: "",
      startedAt: "2026-12-14T10:34:00.000Z",
      durationMs: 4_000,
      tokens: null,
      costUsd: null,
      costBasis: "list",
      turns: null,
      compactions: 0,
      outcome: "returned",
      terminalReason: null,
      transcript: "ledger/4-security.transcript.jsonl",
      leftovers: null,
    },
  ]);
});

test("records a line in the ledger for each check run, with that check's failure lines, among the agent calls' lines", async () => {
  const run = {
    check: TESTS,
    tier: "full",
    startedAt: "2026-12-14T10:32:07.000Z",
    durationMs: 1_000,
  } as const;

  const { lines } = await recorded([
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "implementer",
      settings: SETTINGS,
      call: agentCall("ledger", 1, done("Recorded every agent call.")),
    },
    {
      kind: "check-run-ended",
      story: HEADING,
      run: {
        ...run,
        outcome: { kind: "failed", exitCode: 1 },
        output: "FAIL ledger.test.ts\n  1 failed in 12ms\n",
        log: "ledger/2-full-tests.log",
      },
    },
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "fixer",
      settings: SETTINGS,
      call: fixerCall(3, FIXED),
    },
    {
      kind: "check-run-ended",
      story: HEADING,
      run: {
        ...run,
        outcome: { kind: "passed" },
        output: "",
        log: "ledger/4-full-tests.log",
      },
    },
  ]);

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
    lines.map((line) =>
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
  ]);
});

test("records a line in the ledger for every agent call, failed calls included, with the drain, the story, the step's settings and what the call left behind", async () => {
  const { lines } = await recorded([
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "implementer",
      settings: SETTINGS,
      call: {
        ...agentCall("ledger", 1, noResult({ kind: "missing" })),
        leftovers: "ledger/1-implementer.uncommitted.patch",
      },
    },
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "implementer",
      settings: SETTINGS,
      call: agentCall("ledger", 2, done("Recorded every agent call.")),
    },
    {
      kind: "agent-call-ended",
      story: { id: "report", title: "Story report" },
      step: "implementer",
      settings: SETTINGS,
      // Cut off before its `result` event.
      call: {
        outcome: { kind: "failed", reason: "claude-code exited with code 1" },
        startedAt: "2026-12-14T10:36:30.000Z",
        durationMs: 3_750,
        compactions: 1,
        transcript: "report/1-implementer.transcript.jsonl",
      },
    },
  ]);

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
  expect(lines).toEqual([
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
      outcome: "returned",
      terminalReason: "completed",
      transcript: "ledger/2-implementer.transcript.jsonl",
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

test("records the feature review's agent calls and check runs in the ledger with no story", async () => {
  const { lines } = await recorded([
    {
      kind: "agent-call-ended",
      story: null,
      step: "polisher",
      settings: SETTINGS,
      call: {
        outcome: { kind: "returned", result: { dispositions: [] }, commits: 0 },
        startedAt: "2026-12-14T10:44:00.000Z",
        durationMs: 4_000,
        compactions: 0,
        transcript: "_feature-review/4-polisher.transcript.jsonl",
      },
    },
    {
      kind: "check-run-ended",
      story: null,
      run: {
        check: TESTS,
        tier: "full",
        startedAt: "2026-12-14T10:45:00.000Z",
        durationMs: 1_000,
        outcome: { kind: "passed" },
        output: "",
        log: "_feature-review/5-full-tests.log",
      },
    },
  ]);

  expect(
    lines.map((line) =>
      line.kind === "agent-call"
        ? [line.story, line.step, line.transcript]
        : [line.story, line.check, line.output],
    ),
  ).toEqual([
    [null, "polisher", "_feature-review/4-polisher.transcript.jsonl"],
    [null, "tests", "_feature-review/5-full-tests.log"],
  ]);
});

test("puts the drain's experiment label on each line", async () => {
  const { lines } = await recorded([IMPLEMENTED, TESTS_PASSED], {
    label: "opus-max",
  });

  expect(lines.map(({ kind, label }) => `${kind} ${label}`)).toEqual([
    "agent-call opus-max",
    "check-run opus-max",
  ]);
});

test.each([
  ["can't write a line", new FakeLedger({ unwritable: "the disk is full" })],
  ["throws", new FakeLedger({ rejects: new Error("the disk is full") })],
])(
  "says, when the ledger %s, which line it didn't take and why, and still gives back every line it made",
  async (_, ledger) => {
    const { said, made } = await recorded([IMPLEMENTED, TESTS_PASSED], {
      ledger,
    });

    const notWritten = {
      kind: "ledger-not-written",
      story: HEADING,
      reason: "the disk is full",
    };
    expect(said).toEqual([
      { ...notWritten, about: { kind: "agent-call", step: "implementer" } },
      { ...notWritten, about: { kind: "check-run", check: "tests" } },
    ]);
    expect(made.map(({ kind }) => kind)).toEqual(["agent-call", "check-run"]);
  },
);

test("records no line of an event that ends no agent call or check run", async () => {
  const { made, said } = await recorded([
    {
      kind: "step-started",
      story: HEADING,
      step: "implementer",
      settings: SETTINGS,
    },
    {
      kind: "setup-ended",
      story: HEADING,
      run: {
        command: "npm ci",
        startedAt: "2026-12-14T10:31:00.000Z",
        durationMs: 1_000,
        outcome: { kind: "passed" },
        output: "added 12 packages\n",
        log: "ledger/setup.log",
      },
    },
    // A wait for the subscription limit is no agent call.
    {
      kind: "limit-wait-started",
      story: HEADING,
      step: "implementer",
      limit: { window: "five-hour", resetsAt: "2026-12-21T14:30:00.000Z" },
      until: "2026-12-21T14:30:10.000Z",
      waitMs: 7_990_000,
    },
    { kind: "limit-retry-started", story: HEADING, step: "implementer" },
  ]);

  expect({ made, said }).toEqual({ made: [], said: [] });
});

/** The ledger story's heading, which its events carry. */
const HEADING = { id: "ledger", title: "Story ledger" };

/** The step settings each agent call in these tests ran with, none of them a default. */
const SETTINGS: StepSettings = {
  model: "claude-sonnet-5-5",
  effort: "max",
  maxTurns: 40,
  compactAt: 250_000,
};

/** The ledger story's implementer's agent call ended, done. */
const IMPLEMENTED: DrainEvent = {
  kind: "agent-call-ended",
  story: HEADING,
  step: "implementer",
  settings: SETTINGS,
  call: agentCall("ledger", 1, done("Recorded every agent call.")),
};

/** The ledger story's run of the full check `tests` ended, passed. */
const TESTS_PASSED: DrainEvent = {
  kind: "check-run-ended",
  story: HEADING,
  run: PASSED_RUN,
};

/**
 * Has a ledger subscriber of the accounting feature's drain
 * 2026-12-14T103205Z, with no experiment label unless the test gives one,
 * hear each of these events, and waits for its writes. Its ledger keeps
 * every line unless the test gives another. Gives back the lines the ledger
 * kept, in order, the lines the subscriber made, and the events it emitted.
 */
async function recorded(
  events: readonly DrainEvent[],
  {
    ledger = new FakeLedger(),
    label = "",
  }: { readonly ledger?: FakeLedger; readonly label?: string } = {},
): Promise<{
  readonly lines: readonly LedgerLine[];
  readonly made: readonly LedgerLine[];
  readonly said: readonly DrainEvent[];
}> {
  const said: DrainEvent[] = [];
  const subscriber = ledgerSubscriber(
    ledger,
    { drain: "2026-12-14T103205Z", feature: "accounting", label },
    (event) => said.push(event),
  );
  for (const event of events) subscriber.hear(event);
  await subscriber.settled();
  return { lines: ledger.lines, made: subscriber.lines(), said };
}
