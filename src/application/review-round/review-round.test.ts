import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import { expect, test } from "vitest";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { Lens } from "../../domain/agents/lens/lens.ts";
import type { NotApplicableLens } from "../../domain/agents/lens/types/not-applicable-lens.ts";
import type { LensResult } from "../../domain/agents/lens-result/lens-result.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import type { FakeAgentRunner } from "../contracts/agent-runner/fakes/fake-agent-runner.ts";
import { fakeStorySandbox } from "../contracts/agent-runner/fakes/fake-story-sandbox.ts";
import type { Clock } from "../contracts/clock/clock.ts";
import { FakeClock } from "../contracts/clock/fakes/fake-clock.ts";
import { callName } from "../fixtures/call-name.ts";
import { configWith } from "../fixtures/config-with.ts";
import { finding } from "../fixtures/finding.ts";
import { found } from "../fixtures/found.ts";
import { LEDGER } from "../fixtures/ledger.ts";
import { LEDGER_CHANGES } from "../fixtures/ledger-changes.ts";
import { LEDGER_SANDBOX } from "../fixtures/ledger-sandbox.ts";
import { morningClock } from "../fixtures/morning-clock.ts";
import { PASSED_RUN } from "../fixtures/passed-run.ts";
import { QUIET_LENSES } from "../fixtures/quiet-lenses.ts";
import { rateLimited } from "../fixtures/rate-limited.ts";
import { storyRunStateInMemory } from "../fixtures/story-run-state-in-memory.ts";
import { reviewRound } from "./review-round.ts";

test("runs each lens that applies, in their order, in its lens copy and with its step settings, telling it the story, the round, the changes, the latest full check runs, its first number and its earlier findings", async () => {
  const security: StepSettings = {
    model: "claude-opus-5-5",
    effort: "max",
    maxTurns: 80,
    compactAt: 200_000,
  };

  const { review, runner } = await reviewing(
    {},
    {
      lenses: { applying: ["security", "completeness"], notApplicable: [] },
      config: configWith({
        steps: {
          ...DEFAULT_STEPS,
          lenses: { ...DEFAULT_STEPS.lenses, security },
        },
      }),
    },
  );
  const result = await review;

  const input = {
    story: LEDGER,
    round: 1,
    changes: LEDGER_CHANGES,
    fullChecks: [PASSED_RUN],
    numberFrom: 1,
    earlier: [],
  };
  expect(runner.calls.slice(1)).toEqual([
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
  ]);
  expect(result).toEqual({ kind: "reviewed" });
});

test("reviews a story whose lenses report only findings that triage defers or drops, and saves its review round with each finding where triage routed it", async () => {
  // README.md is no file the story changed.
  const design = finding("completeness", 1, "design", { file: "README.md" });
  const suggestion = finding("completeness", 2, "suggestion");
  const performance = finding("conventions", 1, "performance");
  const unproven = finding("conventions", 2, "convention", { proven: false });
  const accessibility = finding("security", 1, "accessibility");

  const { review, state } = await reviewing({
    lenses: {
      completeness: [found(design, suggestion)],
      conventions: [found(performance, unproven)],
      security: [found(accessibility)],
    },
  });
  const result = await review;

  expect(state.steps()).toStrictEqual([
    {
      step: "review-round",
      round: 1,
      head: "ledger-tip",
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
    },
  ]);
  expect(result).toEqual({ kind: "reviewed" });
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
  "needs a human once every other lens has settled when the security lens $name, with its lens copies removed",
  async ({ calls, reason }) => {
    const settles = Promise.withResolvers<void>();

    const { review, runner, events } = await reviewing(
      {
        lenses: {
          completeness: [{ call: found(), until: settles.promise }],
          security: calls,
        },
      },
      {
        // Once the security lens's step has its last call, the completeness
        // lens may end.
        onEvent: (event, ran) => {
          if (
            event.kind === "agent-call-ended" &&
            event.step === "security" &&
            ran.filter(
              (call) =>
                call.kind === "lens-ran" || call.kind === "lens-retried",
            ).length ===
              calls.length + 2
          ) {
            settles.resolve();
          }
        },
      },
    );
    const result = await review;

    expect({
      ended: events
        .filter((event) => event.kind === "agent-call-ended")
        .map((event) => event.step)
        .slice(-2),
      last: runner.calls.map(callName).at(-1),
      outcome: result,
    }).toEqual({
      ended: ["security", "completeness"],
      last: "lens-copies-removed",
      outcome: { kind: "needs-human", reason },
    });
  },
);

test("needs a human for both of two lenses with problems, named in their order", async () => {
  const { review } = await reviewing({
    lenses: {
      security: [{ kind: "failed", reason: "claude-code exited with code 1" }],
      completeness: [{ kind: "ended-early", terminalReason: "max_turns" }],
    },
  });

  expect(await review).toEqual({
    kind: "needs-human",
    reason:
      "the completeness lens's agent call ended early (max_turns): it reached its maxTurns limit; the security lens's agent call failed: claude-code exited with code 1",
  });
});

test("retries a lens's missing result in its session, in its lens copy, with the lens's step settings, and reports each retry as it starts", async () => {
  const { review, runner, events } = await reviewing({
    lenses: { security: [lensNoResult(), found()] },
  });
  const result = await review;

  const told = runner.calls.flatMap((call) =>
    call.kind === "lens-ran" && call.lens === "security" ? [call.input] : [],
  );
  expect(told).toHaveLength(1);
  expect({
    retried: runner.calls.filter(({ kind }) => kind === "lens-retried"),
    events: events.filter((event) => event.kind === "result-retry-started"),
    outcome: result,
  }).toEqual({
    retried: [
      {
        kind: "lens-retried",
        story: "ledger",
        lens: "security",
        // What its first call was told, against which its result is read.
        input: told[0],
        retry: {
          kind: "result-retry",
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
        story: HEADING,
        step: "security",
        retry: 1,
        retries: 2,
        problem: { kind: "missing" },
      },
    ],
    outcome: { kind: "reviewed" },
  });
});

test("waits out the subscription limit for a lens that hits it on its own, while the other lenses go on, then settles the round after its limit retry, and removes the lens copies once", async () => {
  const waitStarted = Promise.withResolvers<void>();
  const othersEnded = Promise.withResolvers<void>();
  let others = 0;
  const clock = new FakeClock({
    start: "2026-12-14T10:30:00.000Z",
    whileWaiting: async () => othersEnded.promise,
  });

  const { review, runner, events } = await reviewing(
    {
      lenses: {
        completeness: [{ call: found(), until: waitStarted.promise }],
        conventions: [{ call: found(), until: waitStarted.promise }],
        security: [rateLimited(0, "lens-session-ledger-security"), found()],
      },
    },
    {
      clock,
      // The other lenses end only once the security lens waits, and its wait
      // ends only once they have.
      onEvent: (event) => {
        if (event.kind === "limit-wait-started") waitStarted.resolve();
        if (event.kind === "agent-call-ended" && event.step !== "security") {
          others += 1;
          if (others === 2) othersEnded.resolve();
        }
      },
    },
  );
  const result = await review;

  expect(clock.waits).toEqual([new Date("2026-12-14T15:00:10.000Z")]);
  expect(
    events.flatMap((event) =>
      event.kind === "agent-call-ended" ||
      event.kind === "limit-wait-started" ||
      event.kind === "limit-retry-started"
        ? [`${event.kind} ${event.step}`]
        : [],
    ),
  ).toEqual([
    "agent-call-ended security",
    "limit-wait-started security",
    "agent-call-ended completeness",
    "agent-call-ended conventions",
    "limit-retry-started security",
    "agent-call-ended security",
  ]);
  expect({
    retried: runner.calls.flatMap((call) =>
      call.kind === "lens-retried" ? [[call.lens, call.retry]] : [],
    ),
    removed: runner.calls.filter(({ kind }) => kind === "lens-copies-removed"),
    last: runner.calls.map(callName).at(-1),
    outcome: result,
  }).toEqual({
    retried: [
      [
        "security",
        { kind: "limit-retry", session: "lens-session-ledger-security" },
      ],
    ],
    removed: [{ kind: "lens-copies-removed", story: "ledger" }],
    last: "lens-copies-removed",
    outcome: { kind: "reviewed" },
  });
});

test("removes the lens copies once every other lens has settled when a lens throws, then throws its error", async () => {
  const error = new Error("The sandbox's disk is full.");
  const settles = Promise.withResolvers<void>();

  const { review, runner, events } = await reviewing(
    {
      lenses: {
        completeness: [{ call: found(), until: settles.promise }],
        security: [{ call: error, until: Promise.resolve() }],
      },
    },
    {
      onEvent: (event) => {
        if (event.kind === "agent-call-ended" && event.step === "conventions") {
          settles.resolve();
        }
      },
    },
  );

  await expect(review).rejects.toBe(error);
  expect({
    last: runner.calls.map(callName).at(-1),
    ended: events
      .filter((event) => event.kind === "agent-call-ended")
      .map((event) => event.step)
      .slice(-1),
    stepsEnded: events.filter((event) => event.kind === "step-ended"),
  }).toEqual({
    last: "lens-copies-removed",
    ended: ["completeness"],
    stepsEnded: [],
  });
});

test("needs a human, who learns why, when its lens copies can't be added, and no lens runs", async () => {
  const { review, runner, state } = await reviewing({
    lensCopies: { fails: "fatal: '/s/ledger/lenses/security' already exists" },
  });

  expect({
    outcome: await review,
    calls: runner.calls.map(callName),
    steps: state.steps(),
  }).toEqual({
    outcome: {
      kind: "needs-human",
      reason:
        "its lens copies couldn't be added: fatal: '/s/ledger/lenses/security' already exists",
    },
    calls: ["opened"],
    steps: [],
  });
});

test("reviews nothing, with no lens copies, event or step saved, when no lens applies", async () => {
  const { review, runner, events, state } = await reviewing(
    {},
    {
      lenses: {
        applying: [],
        notApplicable: [{ lens: "ui-ux", because: "no-ui-globs" }],
      },
    },
  );

  expect({
    outcome: await review,
    calls: runner.calls.map(callName),
    events,
    steps: state.steps(),
  }).toEqual({
    outcome: { kind: "reviewed" },
    calls: ["opened"],
    events: [],
    steps: [],
  });
});

test("starts each lens's step in their order before any lens runs, reports each agent call as it ends, and ends each step in their order once all have settled", async () => {
  const settles = Promise.withResolvers<void>();

  const { review, events } = await reviewing(
    { lenses: { completeness: [{ call: found(), until: settles.promise }] } },
    {
      onEvent: (event) => {
        if (event.kind === "agent-call-ended" && event.step === "security") {
          settles.resolve();
        }
      },
    },
  );
  await review;

  expect(
    events.map((event) =>
      "step" in event ? `${event.kind} ${event.step}` : event.kind,
    ),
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

/** The ledger story's heading, which its events carry. */
const HEADING = { id: "ledger", title: "Story ledger" };

/** A lens's agent call with no `<lens-result>` block. */
function lensNoResult(): AgentCallOutcome<LensResult> {
  return {
    kind: "no-result",
    problem: { kind: "missing" },
    commits: 0,
    session: "lens-session-ledger-security",
  };
}

/**
 * Starts the ledger story's review round 1 in its sandbox, which replays
 * this script: its lenses, every one but UI/UX unless the test names others,
 * review the ledger's changes, under the fake config's defaults unless the
 * test gives its own, with `tests` passed as the latest full check run, on a
 * fake clock unless the test gives its own. Each event goes to `onEvent`
 * too, if the test gives one, with the sandbox's calls so far. Gives back
 * the round as it runs, the sandbox's runner, its events, and its state.
 */
async function reviewing(
  script: Parameters<typeof fakeStorySandbox>[0],
  {
    lenses = {
      applying: QUIET_LENSES,
      notApplicable: [{ lens: "ui-ux", because: "no-ui-globs" }],
    },
    config = configWith({}),
    clock = morningClock(),
    onEvent,
  }: {
    readonly lenses?: {
      readonly applying: readonly Lens[];
      readonly notApplicable: readonly NotApplicableLens[];
    };
    readonly config?: Config;
    readonly clock?: Clock;
    readonly onEvent?: (
      event: DrainEvent,
      calls: FakeAgentRunner["calls"],
    ) => void;
  } = {},
) {
  const { sandbox, runner } = await fakeStorySandbox(script, LEDGER_SANDBOX);
  const state = storyRunStateInMemory();
  const events: DrainEvent[] = [];
  const review = reviewRound(sandbox, {
    work: { story: LEDGER },
    round: 1,
    lenses,
    changes: LEDGER_CHANGES,
    storyFiles: ["ledger.txt"],
    earlierOf: () => [],
    numberFrom: () => 1,
    latest: [PASSED_RUN],
    config,
    state,
    clock,
    onEvent: (event) => {
      events.push(event);
      onEvent?.(event, runner.calls);
    },
  });
  return { review, runner, events, state };
}
