// The AgentRunner contract's suite (.claude/rules/testing.md), for the
// implementer: every agent runner turns the same implementer's reply into the
// same outcome.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../src/domain/agents/implementer-result/implementer-result.ts";
import type { ResultFields } from "../../stub-claude/types/result-fields.ts";
import type { StreamStep } from "../../stub-claude/types/stream-step.ts";
import { flagValue } from "../../utils/flag-value.ts";
import { anyText } from "./constants/any-text.ts";
import { criterion } from "./constants/criterion.ts";
import { done } from "./constants/done.ts";
import { FIVE_HOUR_LIMIT } from "./constants/five-hour-limit.ts";
import { implementerInput } from "./constants/implementer-input.ts";
import { LEDGER_COMMIT } from "./constants/ledger-commit.ts";
import { LEDGER_SESSION } from "./constants/ledger-session.ts";
import { LEDGER_STORY } from "./constants/ledger-story.ts";
import { LIMIT_HIT } from "./constants/limit-hit.ts";
import { LIMIT_RETRY_TEXT } from "./constants/limit-retry-text.ts";
import { RETRY_TEXT } from "./constants/retry-text.ts";
import { SANDBOX_TIMEOUT } from "./constants/sandbox-timeout.ts";
import { SESSION_LIMIT } from "./constants/session-limit.ts";
import { SETTINGS } from "./constants/settings.ts";
import { STEP_1 } from "./constants/step-1.ts";
import { STORY_BRANCH } from "./constants/story-branch.ts";
import { TURN_LIMIT } from "./constants/turn-limit.ts";
import { implementAndLimitRetry } from "./utils/implement-and-limit-retry.ts";
import { implementAndRetry } from "./utils/implement-and-retry.ts";
import { implementOnce } from "./utils/implement-once.ts";
import { isAgentCall } from "./utils/is-agent-call.ts";
import { onlyPrompt } from "./utils/only-prompt.ts";
import { sandcastleRunner } from "./utils/sandcastle-runner.ts";
import { tagged } from "./utils/tagged.ts";
import { textContaining } from "./utils/text-containing.ts";
import { withHostChange } from "./utils/with-host-change.ts";

/** An implementer's agent call, as a test arranges it. */
type Scenario = {
  readonly name: string;
  /** What the implementer does, for a runner that runs one. */
  readonly implementer: {
    /** The text its reply ends with. */
    readonly reply: string;
    /** Its stream's events, in place of the reply alone. */
    readonly stream?: readonly StreamStep[];
    /** How many commits it makes. */
    readonly commits: number;
    readonly exitCode?: number;
    /** Whether its `result` event reports an error. */
    readonly isError?: boolean;
    /** Its `result` event's fields, over the stub's defaults. */
    readonly result?: ResultFields;
    /** The fields its `result` event leaves out. */
    readonly resultWithout?: readonly (keyof ResultFields)[];
  };
  /**
   * Whether the story branch on the host has a change, once the sandbox
   * opens, that stops the implementer's first commit from reaching it.
   */
  readonly hostConflicts?: boolean;
  /** What a runner that runs no implementer gives in its place. */
  readonly outcome: AgentCallOutcome<ImplementerResult>;
  /** The outcome every runner gives, where it may differ in its details. */
  readonly expected?: unknown;
};

/**
 * A result retry's agent call, as a test arranges it. It follows an
 * implementer that ends without a result, with one commit.
 */
type RetryScenario = {
  readonly name: string;
  /** What the retry does, for a runner that runs one. */
  readonly retry: {
    /** The text its reply ends with. */
    readonly reply: string;
    /** How many commits it makes. */
    readonly commits: number;
    readonly exitCode?: number;
  };
  /** What a runner that runs no retry gives in its place. */
  readonly outcome: AgentCallOutcome<ImplementerResult>;
  /** The outcome every runner gives, where it may differ in its details. */
  readonly expected?: unknown;
};

type Implementation = {
  readonly name: string;
  /**
   * An agent runner on which the ledger story's implementer, on the branch
   * `story/accounting/ledger`, does what the scenario says.
   */
  readonly arrange: (scenario: Scenario) => Promise<AgentRunner>;
  /**
   * An agent runner on which the ledger story's implementer ends without a
   * result, and its result retry does what the scenario says.
   */
  readonly arrangeRetry: (scenario: RetryScenario) => Promise<AgentRunner>;
  /**
   * An agent runner on which the ledger story's implementer commits, then
   * hits the subscription limit, and its limit retry does what the scenario
   * says.
   */
  readonly arrangeLimitRetry: (scenario: RetryScenario) => Promise<AgentRunner>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeAgentRunner",
    arrange: async ({ outcome }) =>
      new FakeAgentRunner({ ledger: { kind: "opens", implementer: outcome } }),
    arrangeRetry: async ({ outcome }) =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: {
            kind: "no-result",
            problem: { kind: "missing" },
            commits: 1,
            session: LEDGER_SESSION,
          },
          retries: [outcome],
        },
      }),
    arrangeLimitRetry: async ({ outcome }) =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: {
            kind: "rate-limited",
            limit: FIVE_HOUR_LIMIT,
            commits: 1,
            session: LEDGER_SESSION,
          },
          retries: [outcome],
        },
      }),
  },
  {
    name: "SandcastleAgentRunner",
    arrange: async ({ implementer, hostConflicts }) => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          commits: Array.from({ length: implementer.commits }, (_, index) => ({
            message: `feat(ledger): step ${index + 1}`,
            files: { [`ledger-${index + 1}.txt`]: `step ${index + 1}\n` },
          })),
          stream: implementer.stream ?? [{ text: implementer.reply }],
          ...(implementer.isError === true || implementer.result !== undefined
            ? {
                result: {
                  ...(implementer.isError === true ? { is_error: true } : {}),
                  ...implementer.result,
                },
              }
            : {}),
          ...(implementer.resultWithout === undefined
            ? {}
            : { resultWithout: implementer.resultWithout }),
          ...(implementer.exitCode === undefined
            ? {}
            : { exitCode: implementer.exitCode }),
        },
      ]);
      return hostConflicts === true
        ? withHostChange(runner, repo, "untracked")
        : runner;
    },
    arrangeRetry: async ({ retry }) => {
      const { runner } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          commits: [STEP_1],
          stream: [{ text: "I'm done." }],
        },
        {
          promptContains: RETRY_TEXT,
          commits: Array.from({ length: retry.commits }, (_, index) => ({
            message: `fix(ledger): retry ${index + 1}`,
            files: { [`retry-${index + 1}.txt`]: `retry ${index + 1}\n` },
          })),
          stream: [{ text: retry.reply }],
          ...(retry.exitCode === undefined ? {} : { exitCode: retry.exitCode }),
        },
      ]);
      return runner;
    },
    arrangeLimitRetry: async ({ retry }) => {
      const { runner } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          commits: [STEP_1],
          ...LIMIT_HIT,
        },
        {
          promptContains: LIMIT_RETRY_TEXT,
          commits: Array.from({ length: retry.commits }, (_, index) => ({
            message: `feat(ledger): after the limit ${index + 1}`,
            files: { [`after-${index + 1}.txt`]: `after ${index + 1}\n` },
          })),
          stream: [{ text: retry.reply }],
          ...(retry.exitCode === undefined ? {} : { exitCode: retry.exitCode }),
        },
      ]);
      return runner;
    },
  },
];

/** Claude Code's text when compaction keeps refilling the context. */
const THRASHING =
  "Autocompact is thrashing: the context refilled to the limit within 3 turns of the previous compact, 3 times in a row.";

const scenarios: readonly Scenario[] = [
  {
    name: "is done with a commit",
    implementer: {
      reply: tagged({
        outcome: "done",
        criteria: [criterion],
        summary: "Each agent call appends a line to ledger.txt.",
        subject: "feat(ledger): record every agent call",
      }),
      commits: 1,
    },
    outcome: {
      kind: "returned",
      result: {
        outcome: { kind: "done" },
        criteria: [criterion],
        summary: "Each agent call appends a line to ledger.txt.",
        subject: "feat(ledger): record every agent call",
      },
      commits: 1,
    },
  },
  {
    name: "asks a question",
    implementer: {
      reply: tagged({
        outcome: "needs-human",
        question: "Which file should the ledger go in?",
        criteria: [{ ...criterion, met: false, evidence: "Not started." }],
        summary: "Stopped before writing the ledger.",
      }),
      commits: 0,
    },
    outcome: {
      kind: "returned",
      result: {
        outcome: {
          kind: "needs-human",
          question: "Which file should the ledger go in?",
        },
        criteria: [{ ...criterion, met: false, evidence: "Not started." }],
        summary: "Stopped before writing the ledger.",
      },
      commits: 0,
    },
  },
  {
    name: "proposes a split",
    implementer: {
      reply: tagged({
        outcome: "split-proposed",
        stories: [
          { title: "Record agent calls", acceptanceCriteria: ["A line each."] },
          { title: "Record check runs", acceptanceCriteria: ["A line each."] },
        ],
        criteria: [],
        summary: "The story holds two.",
      }),
      commits: 0,
    },
    outcome: {
      kind: "returned",
      result: {
        outcome: {
          kind: "split-proposed",
          stories: [
            {
              title: "Record agent calls",
              acceptanceCriteria: ["A line each."],
            },
            {
              title: "Record check runs",
              acceptanceCriteria: ["A line each."],
            },
          ],
        },
        criteria: [],
        summary: "The story holds two.",
      },
      commits: 0,
    },
  },
  {
    name: "ends without a result",
    implementer: { reply: "I'm done.", commits: 1 },
    outcome: {
      kind: "no-result",
      problem: { kind: "missing" },
      commits: 1,
      session: LEDGER_SESSION,
    },
  },
  {
    name: "gives a result that isn't JSON",
    implementer: {
      reply: '<implementer-result>{"outcome": "done",}</implementer-result>',
      commits: 1,
    },
    outcome: {
      kind: "no-result",
      problem: {
        kind: "invalid-json",
        detail: "Expected a property name.",
        block: '{"outcome": "done",}',
      },
      commits: 1,
      session: LEDGER_SESSION,
    },
    expected: {
      kind: "no-result",
      problem: {
        kind: "invalid-json",
        detail: anyText,
        block: '{"outcome": "done",}',
      },
      commits: 1,
      session: LEDGER_SESSION,
    },
  },
  {
    name: "gives a result that doesn't match its schema",
    implementer: {
      reply: tagged({ outcome: "done", criteria: [], summary: "Done." }),
      commits: 1,
    },
    outcome: {
      kind: "no-result",
      problem: {
        kind: "fails-schema",
        detail: "criteria is empty.",
        block: '\n{"outcome":"done","criteria":[],"summary":"Done."}\n',
      },
      commits: 1,
      session: LEDGER_SESSION,
    },
    expected: {
      kind: "no-result",
      problem: {
        kind: "fails-schema",
        detail: anyText,
        block: '\n{"outcome":"done","criteria":[],"summary":"Done."}\n',
      },
      commits: 1,
      session: LEDGER_SESSION,
    },
  },
  {
    name: "exits 1",
    implementer: { reply: "Interrupted.", commits: 0, exitCode: 1 },
    outcome: {
      kind: "failed",
      reason: "claude-code exited with code 1: Interrupted.",
    },
    expected: {
      kind: "failed",
      reason: textContaining("exited with code 1"),
    },
  },
  {
    name: "reports an error",
    implementer: {
      reply: "API Error: 500 Internal server error",
      commits: 0,
      isError: true,
    },
    outcome: {
      kind: "failed",
      reason:
        "claude-code exited with code 1: API Error: 500 Internal server error",
    },
    expected: {
      kind: "failed",
      reason: textContaining("API Error: 500 Internal server error"),
    },
  },
  {
    name: "reaches its turn limit",
    implementer: {
      reply: "Still working on the ledger.",
      commits: 1,
      result: TURN_LIMIT,
    },
    outcome: { kind: "ended-early", terminalReason: "max_turns" },
  },
  {
    name: "reaches its budget",
    implementer: {
      reply: "Still working on the ledger.",
      commits: 1,
      result: {
        subtype: "error_max_budget_usd",
        is_error: true,
        terminal_reason: "budget_exhausted",
        result: "",
      },
    },
    outcome: { kind: "ended-early", terminalReason: "budget_exhausted" },
  },
  {
    // Claude Code ends such a call with a `subtype` of `success` (ADR 0004).
    name: "thrashes after compacting",
    implementer: {
      reply: "Reading part 3.",
      stream: [{ compaction: {} }, { text: "Reading part 3." }],
      commits: 1,
      result: {
        subtype: "success",
        is_error: true,
        terminal_reason: "rapid_refill_breaker",
        result: THRASHING,
      },
    },
    outcome: {
      kind: "ended-early",
      terminalReason: "rapid_refill_breaker",
      detail: THRASHING,
    },
  },
  {
    // The reset comes from the rate_limit_event, not the error's text.
    name: "hits the subscription limit",
    implementer: { reply: SESSION_LIMIT, ...LIMIT_HIT, commits: 0 },
    outcome: {
      kind: "rate-limited",
      limit: FIVE_HOUR_LIMIT,
      commits: 0,
      session: LEDGER_SESSION,
    },
  },
  {
    name: "commits, then hits the subscription limit",
    implementer: { reply: SESSION_LIMIT, ...LIMIT_HIT, commits: 1 },
    outcome: {
      kind: "rate-limited",
      limit: FIVE_HOUR_LIMIT,
      commits: 1,
      session: LEDGER_SESSION,
    },
  },
  {
    name: "hits the subscription limit, its stream with no rate_limit_event",
    implementer: {
      reply: SESSION_LIMIT,
      ...LIMIT_HIT,
      stream: [{ rateLimitError: SESSION_LIMIT }],
      commits: 0,
    },
    outcome: { kind: "rate-limited", commits: 0, session: LEDGER_SESSION },
  },
  {
    name: "leaves the host out of step",
    implementer: {
      reply: tagged({
        outcome: "done",
        criteria: [criterion],
        summary: "Each agent call appends a line to ledger-1.txt.",
      }),
      commits: 1,
    },
    hostConflicts: true,
    outcome: {
      kind: "out-of-step",
      reason:
        "the sandbox's branch has tree 4b825dc on the host and 9d1c2e7 in the sandbox. The sandbox's commits since it opened are in .sandcastle-drain/runs/2026-12-14T103205Z/ledger/1-implementer.sandbox-commits.patch",
    },
    expected: { kind: "out-of-step", reason: anyText },
  },
];

const retryScenarios: readonly RetryScenario[] = [
  {
    name: "returns a valid result",
    retry: { reply: tagged(done), commits: 0 },
    outcome: {
      kind: "returned",
      result: {
        outcome: { kind: "done" },
        criteria: [criterion],
        summary: "Each agent call appends a line to ledger.txt.",
      },
      commits: 0,
    },
  },
  {
    name: "still gives no result",
    retry: { reply: "Still done.", commits: 0 },
    outcome: {
      kind: "no-result",
      problem: { kind: "missing" },
      commits: 0,
      session: LEDGER_SESSION,
    },
  },
  {
    name: "commits, and exits 1",
    retry: { reply: "Interrupted.", commits: 1, exitCode: 1 },
    outcome: {
      kind: "failed",
      reason: "claude-code exited with code 1: Interrupted.",
    },
    expected: { kind: "failed", reason: textContaining("exited with code 1") },
  },
];

describe.each(implementations)(
  "$name",
  ({ arrange, arrangeRetry, arrangeLimitRetry }) => {
    test.each(scenarios)(
      "an implementer that $name",
      async (scenario) => {
        const runner = await arrange(scenario);

        const call = await implementOnce(runner, implementerInput);

        expect(call).toEqual(scenario.expected ?? scenario.outcome);
      },
      SANDBOX_TIMEOUT,
    );

    test.each(retryScenarios)(
      "a result retry that $name, in the session it resumes",
      async (scenario) => {
        const runner = await arrangeRetry(scenario);

        const { retry, retrySession } = await implementAndRetry(runner, 1);

        expect({ retry, retrySession }).toEqual({
          retry: scenario.expected ?? scenario.outcome,
          retrySession: LEDGER_SESSION,
        });
      },
      SANDBOX_TIMEOUT,
    );

    // Its result is read as the implementer's, whatever it was told.
    test.each(retryScenarios.slice(0, 2))(
      "a limit retry that $name, in the session it resumes",
      async (scenario) => {
        const runner = await arrangeLimitRetry(scenario);

        const { retry, retrySession } = await implementAndLimitRetry(runner);

        expect({ retry, retrySession }).toEqual({
          retry: scenario.expected ?? scenario.outcome,
          retrySession: LEDGER_SESSION,
        });
      },
      SANDBOX_TIMEOUT,
    );

    test(
      "numbers the sandbox's check runs and agent calls in one sequence, for their logs and transcripts",
      async () => {
        const [isDone] = scenarios;
        if (isDone === undefined) throw new Error("No scenario to arrange.");
        const runner = await arrange(isDone);
        const opening = await runner.openSandbox({
          id: "ledger",
          branch: STORY_BRANCH,
        });
        if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
        const tests = { name: "tests", command: "true" };
        let named: readonly string[];
        try {
          const setup = await opening.sandbox.checks.runSetup("true");
          const call = await opening.sandbox.runImplementer(
            implementerInput,
            SETTINGS,
          );
          const check = await opening.sandbox.checks.runCheck(tests, "full");
          named = [setup.log, call.transcript, check.log];
        } finally {
          await opening.sandbox.close();
        }

        expect(named).toEqual([
          "ledger/setup.log",
          "ledger/1-implementer.transcript.jsonl",
          "ledger/2-full-tests.log",
        ]);
      },
      SANDBOX_TIMEOUT,
    );
  },
);

describe("SandcastleAgentRunner, on a limit retry", () => {
  test(
    "resumes the session the limit stopped, says the limit has reset, that its commits are kept and what it left uncommitted was discarded, and asks for its result",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          commits: [STEP_1],
          ...LIMIT_HIT,
        },
        { promptContains: LIMIT_RETRY_TEXT, stream: [{ text: tagged(done) }] },
      ]);

      await implementAndLimitRetry(runner);

      const retry = (await stub.invocations())[1];
      expect({
        resume: flagValue(retry?.args ?? [], "--resume"),
        prompt: retry?.prompt,
      }).toEqual({
        resume: LEDGER_SESSION,
        prompt: [
          "The subscription limit has reset, so you can go on.",
          "",
          "Your commits are kept, but anything you left uncommitted was discarded. Check `git status` and `git log`, and redo what's missing.",
          "",
          "Carry on where you stopped. When you're done, end your reply with your <implementer-result> block, as you were asked.",
        ].join("\n"),
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, on a result retry", () => {
  test.each([
    {
      problem: "no result",
      reply: "I'm done.",
      retriesLeft: 1,
      prompt: [
        "Your previous response did not produce valid structured output.",
        "",
        "Retries remaining after this attempt: 1.",
        "",
        "Problem:",
        "Structured output tag <implementer-result> not found in agent output",
        "",
        "Parser detail:",
        "(no parser detail)",
        "",
        "Previous matched output:",
        "(no matching tag was emitted)",
        "",
        "Emit only a corrected <implementer-result> block. Do not change files or run commands.",
      ].join("\n"),
    },
    {
      problem: "a result that isn't JSON",
      reply: '<implementer-result>{"outcome": "done",}</implementer-result>',
      retriesLeft: 0,
      prompt: [
        "Your previous response did not produce valid structured output.",
        "",
        "Retries remaining after this attempt: 0.",
        "",
        "Problem:",
        "Structured output tag <implementer-result> contains invalid JSON",
        "",
        "Parser detail:",
        "Expected double-quoted property name in JSON at position 19 (line 1 column 20)",
        "",
        "Previous matched output:",
        '{"outcome": "done",}',
        "",
        "Emit only a corrected <implementer-result> block. Do not change files or run commands.",
      ].join("\n"),
    },
    {
      problem: "a result that doesn't match its schema",
      reply: tagged({ outcome: "done", criteria: [], summary: "Done." }),
      retriesLeft: 1,
      prompt: [
        "Your previous response did not produce valid structured output.",
        "",
        "Retries remaining after this attempt: 1.",
        "",
        "Problem:",
        "Structured output tag <implementer-result> failed schema validation",
        "",
        "Parser detail:",
        "✖ Too small: expected array to have >=1 items",
        "  → at criteria",
        "",
        "Previous matched output:",
        "",
        '{"outcome":"done","criteria":[],"summary":"Done."}',
        "",
        "",
        "Emit only a corrected <implementer-result> block. Do not change files or run commands.",
      ].join("\n"),
    },
  ])(
    "after $problem, resumes the call's session and says what was wrong in sandcastle's words",
    async ({ reply, retriesLeft, prompt }) => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          stream: [{ text: reply }],
        },
        { promptContains: RETRY_TEXT, stream: [{ text: tagged(done) }] },
      ]);

      await implementAndRetry(runner, retriesLeft);

      const retry = (await stub.invocations())[1];
      expect({
        resume: flagValue(retry?.args ?? [], "--resume"),
        prompt: retry?.prompt,
      }).toEqual({ resume: LEDGER_SESSION, prompt });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "is an agent call of its own: marked, numbered in the story run's logs, with what it left uncommitted saved",
    async () => {
      const commands: string[] = [];
      const { runner, logs } = await sandcastleRunner(
        [
          {
            promptContains: LEDGER_STORY,
            sessionId: LEDGER_SESSION,
            commits: [LEDGER_COMMIT],
            stream: [{ text: "I'm done." }],
          },
          {
            promptContains: RETRY_TEXT,
            uncommitted: { "notes/retry.txt": "Left by the retry.\n" },
            stream: [{ text: tagged(done) }],
          },
        ],
        { onExec: (command) => commands.push(command) },
      );

      const { retry, leftovers } = await implementAndRetry(runner, 1);

      const patch = await readFile(
        path.join(logs, "ledger", "2-implementer.uncommitted.patch"),
        "utf8",
      );
      expect({
        retry: retry.kind,
        agentCalls: commands.filter(isAgentCall).length,
        firstLeftNothing: existsSync(
          path.join(logs, "ledger", "1-implementer.uncommitted.patch"),
        ),
        leftovers,
      }).toEqual({
        retry: "returned",
        agentCalls: 2,
        firstLeftNothing: false,
        leftovers: [undefined, "ledger/2-implementer.uncommitted.patch"],
      });
      expect(patch).toContain("+Left by the retry.");
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, at the edge", () => {
  test(
    "the implementer's commits reach the story branch on the host",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [
            {
              message: "feat(ledger): record every agent call",
              files: { "ledger.txt": "one line per agent call\n" },
            },
          ],
          stream: [{ text: tagged(done) }],
        },
      ]);

      const call = await implementOnce(runner, implementerInput);

      expect(call).toMatchObject({ kind: "returned", commits: 1 });
      expect(await repo.git("log", "-1", "--format=%s", STORY_BRANCH)).toBe(
        "feat(ledger): record every agent call",
      );
      expect(await repo.git("show", `${STORY_BRANCH}:ledger.txt`)).toBe(
        "one line per agent call",
      );
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the implementer's prompt holds its feature, its story with the criteria, the stories drained before it, and how to work",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);

      await implementOnce(runner, {
        ...implementerInput,
        drainedStories: [
          {
            title: "Set up the accounting folder",
            summary: "Added src/accounting/ with an empty index.",
          },
        ],
      });

      const prompt = await onlyPrompt(stub);
      for (const text of [
        "Accounting",
        "drain keeps count of the time and tokens a drain uses.",
        LEDGER_STORY,
        "Every agent call's time and tokens go in the ledger.",
        "- Each agent call appends one line to the ledger.",
        "Set up the accounting folder",
        "Added src/accounting/ with an empty index.",
        "test-first",
        "never start a subject with `[`",
        "never put a `---` line in a message body",
        "Don't switch branches, and don't push.",
        "<implementer-result>",
      ]) {
        expect(prompt).toContain(text);
      }
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the implementer's prompt lists the fast checks, each with its command, to run while it works and before each commit",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);

      await implementOnce(runner, {
        ...implementerInput,
        fastChecks: [
          { name: "lint", command: "npm run lint" },
          { name: "unit-tests", command: "npm test -- --project unit" },
        ],
      });

      const prompt = await onlyPrompt(stub);
      for (const text of [
        "- `lint`: `npm run lint`\n- `unit-tests`: `npm test -- --project unit`",
        "Run the fast checks while you work and before each commit",
      ]) {
        expect(prompt).toContain(text);
      }
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the implementer's prompt shows a fast check of several lines, or with a backtick, as a block",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);

      await implementOnce(runner, {
        ...implementerInput,
        fastChecks: [
          { name: "build", command: "npm run build\nnpm run lint" },
          { name: "shell", command: "echo `date`" },
        ],
      });

      expect(await onlyPrompt(stub)).toContain(
        [
          "- `build`:",
          "",
          "  ```sh",
          "  npm run build",
          "  npm run lint",
          "  ```",
          "",
          "- `shell`:",
          "",
          "  ```sh",
          "  echo `date`",
          "  ```",
        ].join("\n"),
      );
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the implementer's prompt says to run the tests that cover its change when the repo names no fast checks",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);

      await implementOnce(runner, implementerInput);

      expect(await onlyPrompt(stub)).toContain(
        "This repository names no fast checks. Run the tests that cover your change.",
      );
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the story's text reaches the implementer as written, placeholders and commands included",
    async () => {
      const text = [
        "Show {{storyTitle}} and {{KEY}} in the report.",
        "",
        "Then run !`echo hi` by hand.",
        "",
        "## Acceptance criteria",
        "",
        "- It shows $1 and $&.",
      ].join("\n");
      const { runner, stub } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);

      await implementOnce(runner, {
        ...implementerInput,
        story: { ...implementerInput.story, text },
      });

      expect(await onlyPrompt(stub)).toContain(`\n${text}\n`);
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the implementer's agent call is the one command that starts with drain's marker line",
    async () => {
      const commands: string[] = [];
      const { runner } = await sandcastleRunner(
        [{ promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] }],
        { onExec: (command) => commands.push(command) },
      );

      await implementOnce(runner, implementerInput);

      expect({
        runClaude: commands.filter(runsClaude).map(isAgentCall),
        marked: commands.filter(isAgentCall).length,
      }).toEqual({ runClaude: [true], marked: 1 });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a result after the implementer's earlier messages is read",
    async () => {
      const { runner } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [
            {
              message: "feat(ledger): record every agent call",
              files: { "ledger.txt": "one line per agent call\n" },
            },
          ],
          stream: [
            { text: "I'll write the test first, and end with my result." },
            { text: "The <implementer-result> block comes last." },
            { text: `The tests pass.\n\n${tagged(done)}` },
          ],
        },
      ]);

      const call = await implementOnce(runner, implementerInput);

      expect(call).toMatchObject({
        kind: "returned",
        result: { summary: "Each agent call appends a line to ledger.txt." },
      });
    },
    SANDBOX_TIMEOUT,
  );
});

/** Whether a sandbox command runs `claude`, on any of its lines. */
function runsClaude(command: string): boolean {
  return /(?:^|\n)\(?claude /.test(command);
}
