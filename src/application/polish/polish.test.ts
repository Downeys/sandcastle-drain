import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { Check } from "../../domain/checks/check/check.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import { fakeStorySandbox } from "../contracts/agent-runner/fakes/fake-story-sandbox.ts";
import { callName } from "../fixtures/call-name.ts";
import { configWith } from "../fixtures/config-with.ts";
import { declinedIt } from "../fixtures/declined-it.ts";
import { DEFECT } from "../fixtures/defect.ts";
import { finding } from "../fixtures/finding.ts";
import { fixedIt } from "../fixtures/fixed-it.ts";
import { LEDGER } from "../fixtures/ledger.ts";
import { LEDGER_CHANGES } from "../fixtures/ledger-changes.ts";
import { LEDGER_SANDBOX } from "../fixtures/ledger-sandbox.ts";
import { morningClock } from "../fixtures/morning-clock.ts";
import { polished } from "../fixtures/polished.ts";
import { polisherNoResult } from "../fixtures/polisher-no-result.ts";
import { rateLimited } from "../fixtures/rate-limited.ts";
import { storyRunStateInMemory } from "../fixtures/story-run-state-in-memory.ts";
import { TESTS } from "../fixtures/tests.ts";
import { TYPES } from "../fixtures/types.ts";
import { polish } from "./polish.ts";

test("tells the polisher the findings sent to it, in their order, with the story, its changes, the fast checks and its step settings", async () => {
  const polisher: StepSettings = {
    model: "claude-sonnet-5-5",
    effort: "medium",
    maxTurns: 50,
    compactAt: 180_000,
  };
  const gap = finding("completeness", 1, "acceptance gap");
  const injection = finding("security", 1, "security");
  const defect = finding("security", 2, "defect");

  const { calls } = await polishing(
    {
      polisher: [
        polished([fixedIt(gap), fixedIt(injection), declinedIt(defect)]),
      ],
    },
    {
      findings: [gap, injection, defect],
      config: configWith({
        checks: { fast: [LINT, TYPES], full: [TESTS] },
        steps: { ...DEFAULT_STEPS, polisher },
      }),
    },
  );

  expect(calls.find(({ kind }) => kind === "polished")).toEqual({
    kind: "polished",
    story: "ledger",
    input: {
      story: LEDGER,
      findings: [gap, injection, defect],
      changes: LEDGER_CHANGES,
      fastChecks: [LINT, TYPES],
    },
    settings: polisher,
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
  "needs a human, who learns why, when the polisher $name",
  async ({ calls, reason }) => {
    const { result, calls: ran } = await polishing({ polisher: calls });

    expect(ran.map(callName)).toEqual([
      "opened",
      "polished",
      ...calls.slice(1).map(() => "polisher-retried"),
    ]);
    expect(result).toEqual({ kind: "needs-human", reason });
  },
);

test("retries the polisher's missing result in its session, with the findings and the polisher's step settings, and counts the commits of every agent call", async () => {
  const noCommitAtFirst: AgentCallOutcome<PolisherResult> = {
    ...polisherNoResult(),
    commits: 1,
  };

  const { result, calls, steps } = await polishing({
    polisher: [noCommitAtFirst, polished([fixedIt(DEFECT)], 0)],
  });

  expect(calls.find(({ kind }) => kind === "polisher-retried")).toEqual({
    kind: "polisher-retried",
    story: "ledger",
    findings: [DEFECT],
    retry: {
      kind: "result-retry",
      session: "polisher-session-ledger",
      problem: { kind: "missing" },
      retriesLeft: 1,
    },
    settings: DEFAULT_STEPS.polisher,
  });
  expect(steps.find((step) => step.step === "polisher")?.outcome).toEqual(
    polished([fixedIt(DEFECT)], 1),
  );
  expect(result).toEqual({
    kind: "polished",
    dispositions: [fixedIt(DEFECT)],
  });
});

test("waits out the subscription limit when the polisher commits its fix, then hits it, and passes the finding it fixed once its limit retry answers it, with no commit of its own", async () => {
  const { result, calls, steps } = await polishing({
    polisher: [
      rateLimited(1, "polisher-session-ledger"),
      polished([fixedIt(DEFECT)], 0),
    ],
  });

  expect(calls.map(callName)).toEqual([
    "opened",
    "polished",
    "polisher-retried",
  ]);
  expect(calls.find(({ kind }) => kind === "polisher-retried")).toEqual({
    kind: "polisher-retried",
    story: "ledger",
    findings: [DEFECT],
    retry: { kind: "limit-retry", session: "polisher-session-ledger" },
    settings: DEFAULT_STEPS.polisher,
  });
  expect(steps.find((step) => step.step === "polisher")?.outcome).toEqual(
    polished([fixedIt(DEFECT)], 1),
  );
  expect(result).toEqual({
    kind: "polished",
    dispositions: [fixedIt(DEFECT)],
  });
});

test("saves the polisher's step with its round, its declined findings and the session of its last call", async () => {
  const declined = finding("conventions", 1, "convention");
  const call = polished([declinedIt(declined), fixedIt(DEFECT)]);

  const { steps } = await polishing(
    { polisher: [call] },
    { findings: [declined, DEFECT] },
  );

  expect(steps).toStrictEqual([
    {
      step: "polisher",
      round: 1,
      outcome: call,
      session: "polisher-session-ledger",
      declined: [
        { finding: declined, reason: "conventions-1 would add scope." },
      ],
    },
  ]);
});

test("saves the declined findings of a polisher whose work needs a human", async () => {
  const declined = finding("conventions", 1, "convention");

  const { result, steps } = await polishing(
    { polisher: [polished([declinedIt(declined), fixedIt(DEFECT)], 0)] },
    { findings: [declined, DEFECT] },
  );

  expect({ polisher: steps.at(-1), outcome: result.kind }).toMatchObject({
    polisher: {
      step: "polisher",
      declined: [
        { finding: declined, reason: "conventions-1 would add scope." },
      ],
    },
    outcome: "needs-human",
  });
});

test("reports the polisher's step as it starts and ends, and each of its agent calls, with its step settings", async () => {
  const call = polished([fixedIt(DEFECT)]);

  const { events } = await polishing({ polisher: [call] });

  const heading = { id: "ledger", title: "Story ledger" };
  const ran: unknown = expect.objectContaining({
    outcome: call,
    transcript: "ledger/1-polisher.transcript.jsonl",
  });
  expect(events).toEqual([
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
});

/** A check named `lint`. */
const LINT: Check = { name: "lint", command: "npm run lint" };

/**
 * Polishes the ledger story in its sandbox, which replays this script: the
 * defect the security lens found, unless the test sends others, within the
 * ledger's changes, in round 1, under the fake config's defaults unless the
 * test gives its own. Gives back what it came to, the sandbox's calls, its
 * events, and the steps it saved.
 */
async function polishing(
  script: Parameters<typeof fakeStorySandbox>[0],
  {
    findings = [DEFECT],
    config = configWith({}),
  }: { readonly findings?: readonly Finding[]; readonly config?: Config } = {},
) {
  const { sandbox, runner } = await fakeStorySandbox(script, LEDGER_SANDBOX);
  const state = storyRunStateInMemory();
  const events: DrainEvent[] = [];
  const result = await polish(sandbox, {
    work: { story: LEDGER },
    findings,
    round: 1,
    changes: LEDGER_CHANGES,
    config,
    state,
    clock: morningClock(),
    onEvent: (event) => events.push(event),
  });
  return { result, calls: runner.calls, events, steps: state.steps() };
}
