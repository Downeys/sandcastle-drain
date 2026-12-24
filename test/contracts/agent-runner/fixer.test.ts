// The AgentRunner contract's suite (.claude/rules/testing.md), for the fixer.
import { describe, expect, test } from "vitest";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { FixerInput } from "../../../src/application/contracts/agent-runner/types/fixer-input.ts";
import type { StorySandbox } from "../../../src/application/contracts/agent-runner/types/story-sandbox.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentCall } from "../../../src/domain/agents/agent-call/agent-call.ts";
import type { StepSettings } from "../../../src/domain/agents/step-settings/step-settings.ts";
import { PRE_COMPACT_HOOK } from "../../../src/infrastructure/sandcastle-agent-runner/constants/pre-compact-hook.ts";
import type { ResultFields } from "../../stub-claude/types/result-fields.ts";
import type { StreamStep } from "../../stub-claude/types/stream-step.ts";
import { flagValue } from "../../utils/flag-value.ts";
import { anyText } from "./constants/any-text.ts";
import { FIVE_HOUR_LIMIT } from "./constants/five-hour-limit.ts";
import { fixerInput } from "./constants/fixer-input.ts";
import { LEDGER_STORY } from "./constants/ledger-story.ts";
import { LIMIT_HIT } from "./constants/limit-hit.ts";
import { LIMIT_RETRY_TEXT } from "./constants/limit-retry-text.ts";
import { SANDBOX_TIMEOUT } from "./constants/sandbox-timeout.ts";
import { SESSION_LIMIT } from "./constants/session-limit.ts";
import { SETTINGS } from "./constants/settings.ts";
import { STORY_BRANCH } from "./constants/story-branch.ts";
import { TURN_LIMIT } from "./constants/turn-limit.ts";
import { failingRun } from "./utils/failing-run.ts";
import { onlyPrompt } from "./utils/only-prompt.ts";
import { sandcastleRunner } from "./utils/sandcastle-runner.ts";
import { stepFlags } from "./utils/step-flags.ts";
import { textContaining } from "./utils/text-containing.ts";
import { withHostChange } from "./utils/with-host-change.ts";

/** A fixer's agent call, as a test arranges it. */
type FixerScenario = {
  readonly name: string;
  /** What the fixer does, for a runner that runs one. */
  readonly fixer: {
    /** The text its reply ends with. */
    readonly reply: string;
    /** Its stream's events, in place of the reply alone. */
    readonly stream?: readonly StreamStep[];
    /** How many commits it makes. */
    readonly commits: number;
    readonly exitCode?: number;
    /** Its `result` event's fields, over the stub's defaults. */
    readonly result?: ResultFields;
    /** The fields its `result` event leaves out. */
    readonly resultWithout?: readonly (keyof ResultFields)[];
  };
  /** As for an implementer's scenario. */
  readonly hostConflicts?: boolean;
  /** What a runner that runs no fixer gives in its place. */
  readonly outcome: AgentCallOutcome<null>;
  /** The outcome every runner gives, where it may differ in its details. */
  readonly expected?: unknown;
};

type Implementation = {
  readonly name: string;
  /**
   * An agent runner on which the ledger story's fixer does what the scenario
   * says, then each of `resumes` agent calls that resume it fixes nothing.
   */
  readonly arrangeFixer: (
    scenario: FixerScenario,
    resumes?: number,
  ) => Promise<AgentRunner>;
  /**
   * An agent runner on which the ledger story's fixer commits, then hits the
   * subscription limit, and its limit retry fixes the checks with a commit.
   */
  readonly arrangeLimitRetry: () => Promise<AgentRunner>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeAgentRunner",
    arrangeFixer: async ({ outcome }, resumes = 0) =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: new Error("The fixer's tests run no implementer."),
          fixer: [
            outcome,
            ...Array.from({ length: resumes }, () => FIXED_NOTHING),
          ],
        },
      }),
    arrangeLimitRetry: async () =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: new Error("The fixer's tests run no implementer."),
          fixer: [
            {
              kind: "rate-limited",
              limit: FIVE_HOUR_LIMIT,
              commits: 1,
              session: FIXER_SESSION,
            },
            { kind: "returned", result: null, commits: 1 },
          ],
        },
      }),
  },
  {
    name: "SandcastleAgentRunner",
    arrangeFixer: async ({ fixer, hostConflicts }, resumes = 0) => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: FIXER_TEXT,
          sessionId: FIXER_SESSION,
          // The files the shared suite's implementer commits, so that a
          // change on the host conflicts with them too.
          commits: Array.from({ length: fixer.commits }, (_, index) => ({
            message: `fix(ledger): fix ${index + 1}`,
            files: { [`ledger-${index + 1}.txt`]: `fix ${index + 1}\n` },
          })),
          stream: fixer.stream ?? [{ text: fixer.reply }],
          ...(fixer.result === undefined ? {} : { result: fixer.result }),
          ...(fixer.resultWithout === undefined
            ? {}
            : { resultWithout: fixer.resultWithout }),
          ...(fixer.exitCode === undefined ? {} : { exitCode: fixer.exitCode }),
        },
        ...Array.from({ length: resumes }, (_, index) => ({
          promptContains: FIXER_RESUMED_TEXT,
          matchesBefore: index,
          stream: [{ text: "Nothing left to fix." }],
        })),
      ]);
      return hostConflicts === true
        ? withHostChange(runner, repo, "untracked")
        : runner;
    },
    arrangeLimitRetry: async () =>
      (
        await sandcastleRunner([
          {
            promptContains: FIXER_TEXT,
            sessionId: FIXER_SESSION,
            commits: [
              { message: "fix(ledger): fix 1", files: { "fix-1.txt": "1\n" } },
            ],
            ...LIMIT_HIT,
          },
          {
            promptContains: LIMIT_RETRY_TEXT,
            commits: [
              { message: "fix(ledger): fix 2", files: { "fix-2.txt": "2\n" } },
            ],
            stream: [{ text: "Fixed the rest." }],
          },
        ])
      ).runner,
  },
];

/** Text that the fixer's first prompt holds, and no other's. */
const FIXER_TEXT = "You are the fixer";

/** Text that each prompt of a fixer that resumes its session holds. */
const FIXER_RESUMED_TEXT = "The full checks still fail after your last fix.";

/** The session the ledger story's fixer reports. */
const FIXER_SESSION = "f12e5e55-1ed9-4c4e-8f00-000000000003";

/** A fixer's agent call that came to nothing. */
const FIXED_NOTHING: AgentCallOutcome<null> = {
  kind: "returned",
  result: null,
  commits: 0,
};

const fixerScenarios: readonly FixerScenario[] = [
  {
    name: "fixes the checks, with a commit",
    fixer: { reply: "Fixed the ledger's line ends.", commits: 1 },
    outcome: { kind: "returned", result: null, commits: 1 },
  },
  {
    name: "commits nothing",
    fixer: { reply: "The checks pass for me.", commits: 0 },
    outcome: FIXED_NOTHING,
  },
  {
    name: "exits 1",
    fixer: { reply: "Interrupted.", commits: 0, exitCode: 1 },
    outcome: {
      kind: "failed",
      reason: "claude-code exited with code 1: Interrupted.",
    },
    expected: { kind: "failed", reason: textContaining("exited with code 1") },
  },
  {
    name: "reaches its turn limit",
    fixer: { reply: "Still fixing.", commits: 1, result: TURN_LIMIT },
    outcome: { kind: "ended-early", terminalReason: "max_turns" },
  },
  {
    name: "commits, then hits the subscription limit",
    fixer: { reply: SESSION_LIMIT, ...LIMIT_HIT, commits: 1 },
    outcome: {
      kind: "rate-limited",
      limit: FIVE_HOUR_LIMIT,
      commits: 1,
      session: FIXER_SESSION,
    },
  },
  {
    name: "ends out of step with the host",
    fixer: { reply: "Fixed it.", commits: 1 },
    hostConflicts: true,
    outcome: {
      kind: "out-of-step",
      reason:
        "the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox",
    },
    expected: { kind: "out-of-step", reason: anyText },
  },
];

describe.each(implementations)(
  "$name",
  ({ arrangeFixer, arrangeLimitRetry }) => {
    test.each(fixerScenarios)(
      "a fixer that $name",
      async (scenario) => {
        const runner = await arrangeFixer(scenario);

        const call = await fixOnce(runner);

        expect(call.outcome).toEqual(scenario.expected ?? scenario.outcome);
      },
      SANDBOX_TIMEOUT,
    );

    test(
      "numbers the fixer's agent calls in the sandbox's sequence, and a call that resumes the fixer reports the session it resumed",
      async () => {
        const [fixes] = fixerScenarios;
        if (fixes === undefined) throw new Error("No scenario to arrange.");
        const runner = await arrangeFixer(fixes, 1);

        const [first, resumed] = await fixAndResume(runner);

        expect({
          transcripts: [first.transcript, resumed.transcript],
          resumed: resumed.outcome,
          sameSession:
            first.session !== undefined && resumed.session === first.session,
        }).toEqual({
          transcripts: [
            "ledger/1-fixer.transcript.jsonl",
            "ledger/2-fixer.transcript.jsonl",
          ],
          resumed: FIXED_NOTHING,
          sameSession: true,
        });
      },
      SANDBOX_TIMEOUT,
    );

    test(
      "a fixer's limit retry is numbered in the sandbox's sequence, and reports the session it resumed",
      async () => {
        const runner = await arrangeLimitRetry();

        const [first, retried] = await fixAndLimitRetry(runner);

        expect({
          first: first.outcome,
          transcripts: [first.transcript, retried.transcript],
          retried: retried.outcome,
          session: retried.session,
        }).toEqual({
          first: {
            kind: "rate-limited",
            limit: FIVE_HOUR_LIMIT,
            commits: 1,
            session: FIXER_SESSION,
          },
          transcripts: [
            "ledger/1-fixer.transcript.jsonl",
            "ledger/2-fixer.transcript.jsonl",
          ],
          retried: { kind: "returned", result: null, commits: 1 },
          session: FIXER_SESSION,
        });
      },
      SANDBOX_TIMEOUT,
    );
  },
);

describe("SandcastleAgentRunner, on a fixer's limit retry", () => {
  test(
    "resumes the session the limit stopped, and says the limit has reset, that its commits are kept and what it left uncommitted was discarded",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: FIXER_TEXT, sessionId: FIXER_SESSION, ...LIMIT_HIT },
        { promptContains: LIMIT_RETRY_TEXT, stream: [{ text: "Fixed." }] },
      ]);

      await fixAndLimitRetry(runner);

      const [, retried] = await stub.invocations();
      expect({
        resume: flagValue(retried?.args ?? [], "--resume"),
        prompt: retried?.prompt,
      }).toEqual({
        resume: FIXER_SESSION,
        prompt: [
          "The subscription limit has reset, so you can go on.",
          "",
          "Your commits are kept, but anything you left uncommitted was discarded. Check `git status` and `git log`, and redo what's missing.",
          "",
          "Carry on where you stopped.",
        ].join("\n"),
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, the fixer", () => {
  test(
    "the fixer's commits reach the story branch on the host",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: FIXER_TEXT,
          commits: [
            {
              message: "fix(ledger): end each line with LF",
              files: { "ledger.txt": "one line per agent call\n" },
            },
          ],
          stream: [{ text: "Fixed the ledger's line ends." }],
        },
      ]);

      const call = await fixOnce(runner);

      expect(call.outcome).toEqual({
        kind: "returned",
        result: null,
        commits: 1,
      });
      expect(await repo.git("log", "-1", "--format=%s", STORY_BRANCH)).toBe(
        "fix(ledger): end each line with LF",
      );
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the fixer's prompt holds the story with its criteria, the full checks, each failing check's command, exit code and output, and how to work",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: FIXER_TEXT, stream: [{ text: "Fixed." }] },
      ]);

      await fixOnce(runner);

      const prompt = await onlyPrompt(stub);
      for (const text of [
        LEDGER_STORY,
        "Every agent call's time and tokens go in the ledger.",
        "- Each agent call appends one line to the ledger.",
        "- `types`: `npm run typecheck`\n- `tests`: `npm test`",
        '<failing-check name="tests">',
        "<command>\nnpm test\n</command>",
        "It exited 1. Its output:",
        "<output>\nFAIL src/ledger.test.ts > appends a line\nAssertionError: expected '' to be 'one line'\n</output>",
        "Don't weaken, skip or delete a test or a check",
        "never start a subject with `[`",
        "never put a `---` line in a message body",
        "Don't switch branches, and don't push.",
        "no structured result",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("cut to");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the fixer's prompt keeps the last 20,000 characters of a failing check's output, and says it was cut",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: FIXER_TEXT, stream: [{ text: "Fixed." }] },
      ]);
      const kept = `${"x".repeat(19_990)}LAST LINE\n`;

      await fixOnce(runner, {
        ...fixerInput,
        failing: [
          failingRun("tests", 2, `FIRST LINE\n${"y".repeat(500)}${kept}`),
        ],
      });

      const prompt = await onlyPrompt(stub);
      expect(prompt).toContain(
        `It exited 2. Its output, cut to its last 20,000 characters:\n\n<output>\n${kept}</output>`,
      );
      expect(prompt).not.toContain("FIRST LINE");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a fixer's call that resumes it passes --resume with its session, and says which checks still fail, with their output",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: FIXER_TEXT,
          sessionId: FIXER_SESSION,
          stream: [{ text: "Fixed." }],
        },
        { promptContains: FIXER_RESUMED_TEXT, stream: [{ text: "Fixed." }] },
      ]);

      await fixAndResume(runner, {
        session: FIXER_SESSION,
        failing: [failingRun("types", 2, "src/ledger.ts(3,1): error TS2304\n")],
      });

      const [first, resumed] = await stub.invocations();
      expect(flagValue(first?.args ?? [], "--resume")).toBe(undefined);
      expect(flagValue(resumed?.args ?? [], "--resume")).toBe(FIXER_SESSION);
      for (const text of [
        FIXER_RESUMED_TEXT,
        '<failing-check name="types">',
        "<command>\nnpm run typecheck\n</command>",
        "It exited 2. Its output:",
        "src/ledger.ts(3,1): error TS2304",
      ]) {
        expect(resumed?.prompt).toContain(text);
      }
      expect(resumed?.prompt).not.toContain(FIXER_TEXT);
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "passes the fixer's model, effort, limits and compaction window on its call and on the one that resumes it",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: FIXER_TEXT, stream: [{ text: "Fixed." }] },
        { promptContains: FIXER_RESUMED_TEXT, stream: [{ text: "Fixed." }] },
      ]);

      await fixAndResume(runner, undefined, {
        model: "claude-stub-5",
        effort: "medium",
        maxTurns: 60,
        maxBudgetUsd: 3,
        compactAt: 150_000,
      });

      const passed = {
        model: "claude-stub-5",
        effort: "medium",
        maxTurns: "60",
        maxBudgetUsd: "3",
        settings: {
          autoCompactWindow: 150_000,
          hooks: {
            PreCompact: [
              { hooks: [{ type: "command", command: PRE_COMPACT_HOOK }] },
            ],
          },
        },
      };
      expect(
        (await stub.invocations()).map(({ args }) => stepFlags(args)),
      ).toEqual([passed, passed]);
    },
    SANDBOX_TIMEOUT,
  );
});

/** Opens the ledger story's sandbox, runs its fixer once, and closes it. */
async function fixOnce(
  runner: AgentRunner,
  fixer: FixerInput = fixerInput,
  settings: StepSettings = SETTINGS,
): Promise<AgentCall<null>> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    return await opening.sandbox.runFixer(fixer, settings);
  } finally {
    await opening.sandbox.close();
  }
}

/**
 * Opens the ledger story's sandbox, runs its fixer, which must hit the
 * subscription limit and report its session, makes one limit retry of it,
 * and closes the sandbox.
 */
async function fixAndLimitRetry(
  runner: AgentRunner,
): Promise<[AgentCall<null>, AgentCall<null>]> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const first = await opening.sandbox.runFixer(fixerInput, SETTINGS);
    const { outcome } = first;
    if (outcome.kind !== "rate-limited" || outcome.session === undefined) {
      throw new Error(JSON.stringify(outcome));
    }
    const retried = await opening.sandbox.retryFixer(
      { kind: "limit-retry", session: outcome.session },
      SETTINGS,
    );
    return [first, retried];
  } finally {
    await opening.sandbox.close();
  }
}

/**
 * Opens the ledger story's sandbox, runs its fixer, then resumes it, by the
 * session the first call reported unless `resume` gives one, and closes the
 * sandbox.
 */
async function fixAndResume(
  runner: AgentRunner,
  resume?: Parameters<StorySandbox["resumeFixer"]>[0],
  settings: StepSettings = SETTINGS,
): Promise<[AgentCall<null>, AgentCall<null>]> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const first = await opening.sandbox.runFixer(fixerInput, settings);
    const session = first.session;
    if (session === undefined) throw new Error("The fixer had no session.");
    const resumed = await opening.sandbox.resumeFixer(
      resume ?? { session, failing: fixerInput.failing },
      settings,
    );
    return [first, resumed];
  } finally {
    await opening.sandbox.close();
  }
}
