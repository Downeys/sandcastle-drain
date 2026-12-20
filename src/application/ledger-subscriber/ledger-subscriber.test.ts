import { expect, test } from "vitest";
import type { LedgerLine } from "../../domain/accounting/ledger-line/ledger-line.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import { FakeLedger } from "../contracts/ledger/fakes/fake-ledger.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import { agentCall } from "../fixtures/agent-call.ts";
import { done } from "../fixtures/done.ts";
import { FIXED } from "../fixtures/fixed.ts";
import { fixerCall } from "../fixtures/fixer-call.ts";
import { noResult } from "../fixtures/no-result.ts";
import { TESTS } from "../fixtures/tests.ts";
import { ledgerSubscriber } from "./ledger-subscriber.ts";

test("records a line in the ledger for a lens's agent call, with the lens's step settings", async () => {
  const lines = await recorded([
    {
      kind: "agent-call-ended",
      story: HEADING,
      step: "security",
      settings: SETTINGS,
      call: {
        outcome: {
          kind: "returned",
          result: { findings: [], previous: [] },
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

  const lines = await recorded([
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
  const lines = await recorded([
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
  const lines = await recorded([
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

/** The ledger story's heading, which its events carry. */
const HEADING = { id: "ledger", title: "Story ledger" };

/** The step settings each agent call in these tests ran with, none of them a default. */
const SETTINGS: StepSettings = {
  model: "claude-sonnet-5-5",
  effort: "max",
  maxTurns: 40,
  compactAt: 250_000,
};

/**
 * Has a ledger subscriber of the accounting feature's drain
 * 2026-12-14T103205Z, with no experiment label, hear each of these events,
 * and waits for its writes. Gives back the lines its ledger got, in order.
 */
async function recorded(
  events: readonly DrainFeatureEvent[],
): Promise<readonly LedgerLine[]> {
  const ledger = new FakeLedger();
  const subscriber = ledgerSubscriber(
    ledger,
    { drain: "2026-12-14T103205Z", feature: "accounting", label: "" },
    () => {},
  );
  for (const event of events) subscriber.hear(event);
  await subscriber.settled();
  return ledger.lines;
}
