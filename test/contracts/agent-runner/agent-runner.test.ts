// The AgentRunner contract's suite (.claude/rules/testing.md): every agent
// runner turns the same implementer's reply into the same outcome.
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { claudeCode, createSandbox } from "@ai-hero/sandcastle";
import { describe, expect, onTestFinished, test } from "vitest";
import * as z from "zod";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FEATURE_REVIEW_SANDBOX } from "../../../src/application/feature-review/constants/feature-review-sandbox.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { FixerInput } from "../../../src/application/contracts/agent-runner/types/fixer-input.ts";
import type { ImplementerInput } from "../../../src/application/contracts/agent-runner/types/implementer-input.ts";
import type { LensCopies } from "../../../src/application/contracts/agent-runner/types/lens-copies.ts";
import type { LensInput } from "../../../src/application/contracts/agent-runner/types/lens-input.ts";
import type { PolisherInput } from "../../../src/application/contracts/agent-runner/types/polisher-input.ts";
import type { StorySandbox } from "../../../src/application/contracts/agent-runner/types/story-sandbox.ts";
import type { AgentCall } from "../../../src/domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { Check } from "../../../src/domain/checks/check/check.ts";
import type { CheckRun } from "../../../src/domain/checks/check-run/check-run.ts";
import type { Finding } from "../../../src/domain/review/finding/finding.ts";
import type { ReportedFinding } from "../../../src/domain/review/finding/types/reported-finding.ts";
import type { EarlierFinding } from "../../../src/domain/review/re-review/types/earlier-finding.ts";
import type { ImplementerResult } from "../../../src/domain/agents/implementer-result/implementer-result.ts";
import { LENSES } from "../../../src/domain/agents/lens/constants/lenses.ts";
import type { Lens } from "../../../src/domain/agents/lens/lens.ts";
import type { LensResult } from "../../../src/domain/agents/lens-result/lens-result.ts";
import type { PolisherResult } from "../../../src/domain/agents/polisher-result/polisher-result.ts";
import type { StepSettings } from "../../../src/domain/agents/step-settings/step-settings.ts";
import { AGENT_CALL_MARKER } from "../../../src/infrastructure/sandcastle-agent-runner/constants/agent-call-marker.ts";
import { COMPACT_INSTRUCTIONS } from "../../../src/infrastructure/sandcastle-agent-runner/constants/compact-instructions.ts";
import { PRE_COMPACT_HOOK } from "../../../src/infrastructure/sandcastle-agent-runner/constants/pre-compact-hook.ts";
import { SandcastleAgentRunner } from "../../../src/infrastructure/sandcastle-agent-runner/sandcastle-agent-runner.ts";
import { asAgentCall } from "../../../src/infrastructure/sandcastle-agent-runner/utils/as-agent-call.ts";
import { installStubClaude } from "../../stub-claude/stub-claude.ts";
import type { ModelUsage } from "../../stub-claude/types/model-usage.ts";
import type { ResultFields } from "../../stub-claude/types/result-fields.ts";
import type { ScriptedCall } from "../../stub-claude/types/scripted-call.ts";
import type { StreamStep } from "../../stub-claude/types/stream-step.ts";
import type { StubClaude } from "../../stub-claude/types/stub-claude.ts";
import { createTestSandboxProvider } from "../../test-sandbox-provider/test-sandbox-provider.ts";
import type { TestSandboxProvider } from "../../test-sandbox-provider/types/test-sandbox-provider.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { flagValue } from "../../utils/flag-value.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";
import { tempFolder } from "../../utils/temp-folder.ts";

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

/**
 * What an implementer's agent call took, and its result retry's if it has
 * one, as a test arranges them.
 */
type FiguresScenario = {
  readonly name: string;
  /**
   * What the stub answers, for a runner that runs agents: the implementer's
   * call, then its result retry if there's one.
   */
  readonly script: readonly ScriptedCall[];
  /** What a runner that runs no agent gives for each of those calls. */
  readonly calls: readonly AgentCall<ImplementerResult>[];
  /** What every runner gives for the last call, where it may differ in its details. */
  readonly expected?: unknown;
};

/** A fixer's agent call, as a test arranges it. */
type FixerScenario = {
  readonly name: string;
  /** What the fixer does, for a runner that runs one. */
  readonly fixer: {
    /** The text its reply ends with. */
    readonly reply: string;
    /** How many commits it makes. */
    readonly commits: number;
    readonly exitCode?: number;
    /** Its `result` event's fields, over the stub's defaults. */
    readonly result?: ResultFields;
  };
  /** As for an implementer's scenario. */
  readonly hostConflicts?: boolean;
  /** What a runner that runs no fixer gives in its place. */
  readonly outcome: AgentCallOutcome<null>;
  /** The outcome every runner gives, where it may differ in its details. */
  readonly expected?: unknown;
};

/**
 * The security lens's agent calls, as a test arranges them: its first, then
 * its result retry, if it has one.
 */
type LensScenario = {
  readonly name: string;
  /** What each call does, for a runner that runs lenses. */
  readonly replies: readonly {
    /** The text its reply ends with. */
    readonly reply: string;
    readonly exitCode?: number;
    /** Its `result` event's fields, over the stub's defaults. */
    readonly result?: ResultFields;
  }[];
  /** What a runner that runs no lens gives for each call. */
  readonly outcomes: readonly AgentCallOutcome<LensResult>[];
  /**
   * How the round the lens reviews differs from a story's first, which
   * `lensInput` tells it, where it does.
   */
  readonly told?: Partial<Pick<LensInput, "round" | "numberFrom" | "earlier">>;
  /** The last call's outcome every runner gives, where it may differ in its details. */
  readonly expected?: unknown;
};

/**
 * The polisher's agent calls, as a test arranges them: its first, then its
 * result retry, if it has one.
 */
type PolisherScenario = {
  readonly name: string;
  /** What each call does, for a runner that runs the polisher. */
  readonly replies: readonly {
    /** The text its reply ends with. */
    readonly reply: string;
    /** How many commits it makes. Defaults to none. */
    readonly commits?: number;
  }[];
  /** What a runner that runs no polisher gives for each call. */
  readonly outcomes: readonly AgentCallOutcome<PolisherResult>[];
  /** The last call's outcome every runner gives, where it may differ in its details. */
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
  /** An agent runner on which the ledger story's agent calls do what the scenario says. */
  readonly arrangeFigures: (scenario: FiguresScenario) => Promise<AgentRunner>;
  /**
   * An agent runner on which the ledger story's fixer does what the scenario
   * says, then each of `resumes` agent calls that resume it fixes nothing.
   */
  readonly arrangeFixer: (
    scenario: FixerScenario,
    resumes?: number,
  ) => Promise<AgentRunner>;
  /** An agent runner on which the ledger story's security lens does what the scenario says. */
  readonly arrangeLens: (scenario: LensScenario) => Promise<AgentRunner>;
  /** An agent runner on which the ledger story's polisher does what the scenario says. */
  readonly arrangePolisher: (
    scenario: PolisherScenario,
  ) => Promise<AgentRunner>;
};

const STORY_BRANCH = "story/accounting/ledger";

/** Text of the ledger story's that its implementer's prompt holds. */
const LEDGER_STORY = "Record every agent call in the ledger";

/** The session the ledger story's implementer reports. */
const LEDGER_SESSION = "5e55a0b1-1ed9-4c4e-8f00-000000000001";

/** The implementer's step settings, unless a test gives its own. */
const SETTINGS: StepSettings = {
  model: "claude-stub-5",
  effort: "high",
  compactAt: 200_000,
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
    arrangeFigures: async ({ calls: [implementer, ...retries] }) => {
      if (implementer === undefined) throw new Error("No call to arrange.");
      return new FakeAgentRunner({
        ledger: { kind: "opens", implementer, retries },
      });
    },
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
    arrangeLens: async ({ outcomes }) =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: new Error("The lenses' tests run no implementer."),
          lenses: { security: outcomes },
        },
      }),
    arrangePolisher: async ({ outcomes }) =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: new Error("The polisher's tests run no implementer."),
          polisher: outcomes,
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
    arrangeFigures: async ({ script }) =>
      (await sandcastleRunner(script)).runner,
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
          stream: [{ text: fixer.reply }],
          ...(fixer.result === undefined ? {} : { result: fixer.result }),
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
    arrangeLens: async ({ replies }) =>
      (
        await sandcastleRunner(
          replies.map(({ reply, exitCode, result }, index) => ({
            ...(index === 0
              ? { promptContains: SECURITY_TEXT, sessionId: LENS_SESSION }
              : { promptContains: RETRY_TEXT, matchesBefore: index - 1 }),
            stream: [{ text: reply }],
            ...(exitCode === undefined ? {} : { exitCode }),
            ...(result === undefined ? {} : { result }),
          })),
        )
      ).runner,
    arrangePolisher: async ({ replies }) =>
      (
        await sandcastleRunner(
          replies.map(({ reply, commits = 0 }, index) => ({
            ...(index === 0
              ? { promptContains: POLISHER_TEXT, sessionId: POLISHER_SESSION }
              : { promptContains: RETRY_TEXT, matchesBefore: index - 1 }),
            commits: Array.from({ length: commits }, (_, commit) => ({
              message: `fix(ledger): polish ${commit + 1}`,
              files: {
                [`polished-${commit + 1}.txt`]: `polish ${commit + 1}\n`,
              },
            })),
            stream: [{ text: reply }],
          })),
        )
      ).runner,
  },
];

/** Text that the security lens's prompt holds, and no other's. */
const SECURITY_TEXT = "You are drain's security lens.";

/** The session the ledger story's security lens reports. */
const LENS_SESSION = "1e45e55a-1ed9-4c4e-8f00-000000000004";

/** Text that the polisher's first prompt holds, and no other's. */
const POLISHER_TEXT = "You are the polisher";

/** The session the ledger story's polisher reports. */
const POLISHER_SESSION = "9015e55a-1ed9-4c4e-8f00-000000000005";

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

/** Text that every result retry's prompt holds. */
const RETRY_TEXT =
  "Your previous response did not produce valid structured output.";

const input: ImplementerInput = {
  feature: {
    title: "Accounting",
    description: "drain keeps count of the time and tokens a drain uses.",
  },
  story: {
    id: "ledger",
    number: 1,
    title: LEDGER_STORY,
    status: "ready",
    dependencies: [],
    text: "Every agent call's time and tokens go in the ledger.\n\n## Acceptance criteria\n\n- Each agent call appends one line to the ledger.",
    acceptanceCriteria: ["Each agent call appends one line to the ledger."],
    source: "docs/features/accounting/01-ledger.md",
  },
  drainedStories: [],
  fastChecks: [],
};

// Runners word the details of a failure in their own way.
const anyText: unknown = expect.any(String);
const textContaining = (text: string): unknown => expect.stringContaining(text);

const criterion = {
  criterion: "Each agent call appends one line to the ledger.",
  met: true,
  evidence: "ledger.test.ts passes.",
};

/** An implementer's result for a story that's done, as its reply gives it. */
const done = {
  outcome: "done",
  criteria: [criterion],
  summary: "Each agent call appends a line to ledger.txt.",
};

/** The `result` event of an agent call that reached its turn limit. */
const TURN_LIMIT: ResultFields = {
  subtype: "error_max_turns",
  is_error: true,
  terminal_reason: "max_turns",
  result: "",
};

/** Claude Code's text when compaction keeps refilling the context. */
const THRASHING =
  "Autocompact is thrashing: the context refilled to the limit within 3 turns of the previous compact, 3 times in a row.";

/** Claude Code's text in place of a reply, once the subscription limit is reached. */
const SESSION_LIMIT = "You've hit your session limit · resets 4:30am (UTC)";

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
    // Story 17 waits for the reset. Until then it fails, as the stub's
    // `terminal_reason` stays `completed`.
    name: "hits the subscription limit",
    implementer: {
      reply: SESSION_LIMIT,
      stream: [{ rateLimitError: SESSION_LIMIT }],
      commits: 0,
      result: { is_error: true, result: SESSION_LIMIT },
    },
    outcome: {
      kind: "failed",
      reason: `claude-code exited with code 1: ${SESSION_LIMIT}`,
    },
    expected: { kind: "failed", reason: textContaining(SESSION_LIMIT) },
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

// Windows runs every sandbox command through Git for Windows' sh, which is slow to start.
const SANDBOX_TIMEOUT = 60_000;

/** When the runner's clock starts. Each read moves it on 250 ms. */
const CLOCK_START = "2026-12-14T10:32:07.000Z";

const figuresScenarios: readonly FiguresScenario[] = [
  {
    name: "an implementer that's done",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        stream: [
          { text: "Reading the story." },
          { compaction: {} },
          { text: "Writing the ledger." },
          { compaction: {} },
          { text: tagged(done) },
        ],
        result: {
          num_turns: 7,
          model_usage_since_last_result: {
            "claude-stub-5": usageOf(1_200, 18_000, 400_000, 60_000, 2.25),
            "claude-haiku-5-5": usageOf(3_000, 500, 20_000, 4_000, 0.125),
          },
          // What drain never reads them from.
          usage: {
            input_tokens: 9,
            output_tokens: 9,
            cache_read_input_tokens: 9,
            cache_creation_input_tokens: 9,
          },
          modelUsage: {
            "claude-stub-5": usageOf(9_000, 90_000, 900_000, 90_000, 9),
          },
          total_cost_usd: 99,
        },
      },
    ],
    calls: [
      {
        outcome: {
          kind: "returned",
          result: {
            outcome: { kind: "done" },
            criteria: [criterion],
            summary: "Each agent call appends a line to ledger.txt.",
          },
          commits: 0,
        },
        startedAt: CLOCK_START,
        durationMs: 250,
        tokens: {
          input: 4_200,
          output: 18_500,
          cacheRead: 420_000,
          cacheWrite: 64_000,
        },
        costUsd: 2.375,
        turns: 7,
        terminalReason: "completed",
        compactions: 2,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
    ],
  },
  {
    name: "an implementer that reaches its turn limit",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        stream: [{ text: "Still working on the ledger." }],
        result: {
          ...TURN_LIMIT,
          num_turns: 30,
          model_usage_since_last_result: {
            "claude-stub-5": usageOf(800, 9_000, 250_000, 30_000, 1.5),
          },
        },
      },
    ],
    calls: [
      {
        outcome: { kind: "ended-early", terminalReason: "max_turns" },
        startedAt: CLOCK_START,
        durationMs: 250,
        tokens: {
          input: 800,
          output: 9_000,
          cacheRead: 250_000,
          cacheWrite: 30_000,
        },
        costUsd: 1.5,
        turns: 30,
        terminalReason: "max_turns",
        compactions: 0,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
    ],
  },
  {
    // An older Claude Code prints no model_usage_since_last_result.
    name: "a session's first call, whose result event has no usage of its own",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        stream: [{ text: tagged(done) }],
        result: {
          num_turns: 3,
          modelUsage: {
            "claude-stub-5": usageOf(2_000, 6_000, 150_000, 20_000, 0.75),
            "claude-haiku-5-5": usageOf(500, 250, 0, 1_000, 0.25),
          },
        },
        resultWithout: ["model_usage_since_last_result"],
      },
    ],
    calls: [
      {
        outcome: {
          kind: "returned",
          result: {
            outcome: { kind: "done" },
            criteria: [criterion],
            summary: "Each agent call appends a line to ledger.txt.",
          },
          commits: 0,
        },
        startedAt: CLOCK_START,
        durationMs: 250,
        tokens: {
          input: 2_500,
          output: 6_250,
          cacheRead: 150_000,
          cacheWrite: 21_000,
        },
        costUsd: 1,
        turns: 3,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
    ],
  },
  {
    name: "a result retry whose result event has no usage of its own",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        stream: [{ text: "I'm done." }],
        result: {
          num_turns: 12,
          modelUsage: {
            "claude-stub-5": usageOf(2_000, 6_000, 150_000, 20_000, 0.75),
          },
          model_usage_since_last_result: {
            "claude-stub-5": usageOf(2_000, 6_000, 150_000, 20_000, 0.75),
          },
        },
      },
      {
        promptContains: RETRY_TEXT,
        stream: [{ text: tagged(done) }],
        // The session's running total, a model the call before didn't use
        // included.
        result: {
          num_turns: 1,
          modelUsage: {
            "claude-stub-5": usageOf(2_100, 6_400, 180_000, 20_500, 0.875),
            "claude-haiku-5-5": usageOf(300, 50, 0, 200, 0.0625),
          },
        },
        resultWithout: ["model_usage_since_last_result"],
      },
    ],
    calls: [
      {
        outcome: {
          kind: "no-result",
          problem: { kind: "missing" },
          commits: 0,
          session: LEDGER_SESSION,
        },
        startedAt: CLOCK_START,
        durationMs: 250,
        tokens: {
          input: 2_000,
          output: 6_000,
          cacheRead: 150_000,
          cacheWrite: 20_000,
        },
        costUsd: 0.75,
        turns: 12,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
      {
        outcome: {
          kind: "returned",
          result: {
            outcome: { kind: "done" },
            criteria: [criterion],
            summary: "Each agent call appends a line to ledger.txt.",
          },
          commits: 0,
        },
        startedAt: "2026-12-14T10:32:07.500Z",
        durationMs: 250,
        tokens: { input: 400, output: 450, cacheRead: 30_000, cacheWrite: 700 },
        costUsd: 0.1875,
        turns: 1,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/2-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
    ],
  },
  {
    name: "an implementer cut off before its result event",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        stream: [{ text: "Reading the story." }, { compaction: {} }],
        cutOff: true,
      },
    ],
    calls: [
      {
        outcome: {
          kind: "failed",
          reason: "claude-code exited with code 1: Reading the story.",
        },
        startedAt: CLOCK_START,
        durationMs: 250,
        compactions: 1,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
    ],
    expected: {
      outcome: { kind: "failed", reason: textContaining("exited with code 1") },
      startedAt: CLOCK_START,
      durationMs: 250,
      compactions: 1,
      transcript: "ledger/1-implementer.transcript.jsonl",
      session: LEDGER_SESSION,
    },
  },
  {
    name: "an implementer whose stream showed no session",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        failsToStart: true,
      },
    ],
    calls: [
      {
        outcome: { kind: "failed", reason: "claude-code exited with code 1:" },
        startedAt: CLOCK_START,
        durationMs: 250,
        compactions: 0,
        transcript: "ledger/1-implementer.transcript.jsonl",
      },
    ],
    expected: {
      outcome: { kind: "failed", reason: textContaining("exited with code 1") },
      startedAt: CLOCK_START,
      durationMs: 250,
      compactions: 0,
      transcript: "ledger/1-implementer.transcript.jsonl",
    },
  },
];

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

/** A finding as the security lens reports it, which drain gives an id. */
const injection: ReportedFinding = {
  category: "security",
  summary: "The ledger's path comes from the story's id unchecked.",
  file: "src/ledger.ts",
  lines: "12-18",
  evidence: { source: "code", quote: "path.join(root, story.id)" },
  suggestedFix: "Check the id against the story id pattern.",
};

/** A lens's result with no findings. */
const NOTHING_FOUND = { findings: [], previous: [] };

/**
 * The security lens's findings that the ledger story's first review round
 * sent to the polisher: one it fixed and one it declined.
 */
const EARLIER: readonly EarlierFinding[] = [
  {
    finding: { ...injection, id: "security-1", lens: "security" },
    disposition: {
      findingId: "security-1",
      outcome: "fixed",
      reason: "The id is checked against the story id pattern.",
    },
  },
  {
    finding: {
      id: "security-2",
      lens: "security",
      category: "test gap",
      summary: "Nothing tests a story id with a slash.",
      suggestedFix: "",
    },
    disposition: {
      findingId: "security-2",
      outcome: "declined",
      reason: "The story's ids have no slashes.",
    },
  },
];

/**
 * How the security lens's round differs from a story's first in the ledger
 * story's first re-review: its two findings from round 1, which the polisher
 * fixed and declined, and its next finding is its third.
 */
const RE_REVIEW = { round: 2, numberFrom: 3, earlier: EARLIER } as const;

const lensScenarios: readonly LensScenario[] = [
  {
    name: "returns findings, which drain numbers and names for the lens",
    replies: [
      {
        reply: taggedLens({
          findings: [
            // An id and a lens of the agent's own, which drain replaces.
            { ...injection, id: "S1", lens: "conventions" },
            {
              category: "test gap",
              summary: "Nothing tests a story id with a slash.",
              evidence: null,
            },
          ],
          previous: [],
        }),
      },
    ],
    outcomes: [
      {
        kind: "returned",
        result: {
          findings: [
            { ...injection, id: "security-1", lens: "security" },
            {
              id: "security-2",
              lens: "security",
              category: "test gap",
              summary: "Nothing tests a story id with a slash.",
              suggestedFix: "",
            },
          ],
          previous: [],
        },
        commits: 0,
      },
    ],
    expected: {
      kind: "returned",
      result: {
        findings: [
          {
            id: "security-1",
            lens: "security",
            category: "security",
            summary: "The ledger's path comes from the story's id unchecked.",
            file: "src/ledger.ts",
            lines: "12-18",
            evidence: { source: "code", quote: "path.join(root, story.id)" },
            suggestedFix: "Check the id against the story id pattern.",
          },
          {
            id: "security-2",
            lens: "security",
            category: "test gap",
            summary: "Nothing tests a story id with a slash.",
            suggestedFix: "",
          },
        ],
        previous: [],
      },
      commits: 0,
    },
  },
  {
    name: "finds nothing",
    replies: [{ reply: taggedLens({ findings: [] }) }],
    outcomes: [
      {
        kind: "returned",
        result: { findings: [], previous: [] },
        commits: 0,
      },
    ],
  },
  {
    name: "gives no result",
    replies: [{ reply: "The story looks fine." }],
    outcomes: [
      {
        kind: "no-result",
        problem: { kind: "missing" },
        commits: 0,
        session: LENS_SESSION,
      },
    ],
  },
  {
    name: "gives a result that isn't JSON",
    replies: [
      { reply: "Reviewed.\n\n<lens-result>\n{findings: []}\n</lens-result>" },
    ],
    outcomes: [
      {
        kind: "no-result",
        problem: {
          kind: "invalid-json",
          detail: "Expected property name or '}' in JSON at position 1",
          block: "\n{findings: []}\n",
        },
        commits: 0,
        session: LENS_SESSION,
      },
    ],
    expected: {
      kind: "no-result",
      problem: { kind: "invalid-json", detail: anyText, block: anyText },
      commits: 0,
      session: LENS_SESSION,
    },
  },
  {
    name: "gives a finding of a category drain doesn't know",
    replies: [
      {
        reply: taggedLens({
          findings: [{ ...injection, category: "nit" }],
        }),
      },
    ],
    outcomes: [
      {
        kind: "no-result",
        problem: {
          kind: "fails-schema",
          detail: "✖ Invalid option\n  → at findings[0].category",
          block: "",
        },
        commits: 0,
        session: LENS_SESSION,
      },
    ],
    expected: {
      kind: "no-result",
      problem: { kind: "fails-schema", detail: anyText, block: anyText },
      commits: 0,
      session: LENS_SESSION,
    },
  },
  {
    name: "exits 1",
    replies: [{ reply: "Interrupted.", exitCode: 1 }],
    outcomes: [
      {
        kind: "failed",
        reason: "claude-code exited with code 1: Interrupted.",
      },
    ],
    expected: { kind: "failed", reason: textContaining("exited with code 1") },
  },
  {
    name: "reaches its turn limit",
    replies: [{ reply: "Still reviewing.", result: TURN_LIMIT }],
    outcomes: [{ kind: "ended-early", terminalReason: "max_turns" }],
  },
  {
    name: "numbers its findings on from those it returned in earlier rounds",
    told: { numberFrom: 3 },
    replies: [{ reply: taggedLens({ findings: [injection], previous: [] }) }],
    outcomes: [
      {
        kind: "returned",
        result: {
          findings: [{ ...injection, id: "security-3", lens: "security" }],
          previous: [],
        },
        commits: 0,
      },
    ],
  },
  {
    name: "answers in previous for each of its earlier findings once",
    told: RE_REVIEW,
    replies: [
      {
        reply: taggedLens({
          findings: [],
          previous: [
            { id: "security-2", resolved: false },
            { id: "security-1", resolved: true },
          ],
        }),
      },
    ],
    outcomes: [
      {
        kind: "returned",
        result: {
          findings: [],
          previous: [
            { id: "security-2", resolved: false },
            { id: "security-1", resolved: true },
          ],
        },
        commits: 0,
      },
    ],
  },
  previousFailsSchema(
    "misses one of its earlier findings in previous",
    RE_REVIEW,
    [{ id: "security-1", resolved: true }],
    "✖ no answer for security-2\n  → at previous",
  ),
  previousFailsSchema(
    "answers in previous for a finding that isn't one of its earlier ones",
    RE_REVIEW,
    [
      { id: "security-1", resolved: true },
      { id: "security-2", resolved: true },
      { id: "security-9", resolved: false },
    ],
    "✖ security-9 isn't one of its earlier findings\n  → at previous",
  ),
  previousFailsSchema(
    "answers one of its earlier findings twice",
    RE_REVIEW,
    [
      { id: "security-1", resolved: true },
      { id: "security-2", resolved: false },
      { id: "security-1", resolved: false },
    ],
    "✖ security-1 is answered 2 times\n  → at previous",
  ),
  previousFailsSchema(
    "answers in previous in a story's first round, which has no earlier findings",
    {},
    [{ id: "security-1", resolved: true }],
    "✖ security-1 isn't one of its earlier findings\n  → at previous",
  ),
  {
    name: "misses an earlier finding, then answers each on its result retry, its findings numbered on from earlier rounds",
    told: RE_REVIEW,
    replies: [
      {
        reply: taggedLens({
          findings: [injection],
          previous: [{ id: "security-1", resolved: true }],
        }),
      },
      {
        reply: taggedLens({
          findings: [injection],
          previous: [
            { id: "security-1", resolved: true },
            { id: "security-2", resolved: true },
          ],
        }),
      },
    ],
    outcomes: [
      {
        kind: "no-result",
        problem: {
          kind: "fails-schema",
          detail: "✖ no answer for security-2\n  → at previous",
          block: "",
        },
        commits: 0,
        session: LENS_SESSION,
      },
      {
        kind: "returned",
        result: {
          findings: [{ ...injection, id: "security-3", lens: "security" }],
          previous: [
            { id: "security-1", resolved: true },
            { id: "security-2", resolved: true },
          ],
        },
        commits: 0,
      },
    ],
  },
  {
    name: "gives no result, then gives one on its result retry",
    replies: [
      { reply: "The story looks fine." },
      { reply: taggedLens({ findings: [], previous: [] }) },
    ],
    outcomes: [
      {
        kind: "no-result",
        problem: { kind: "missing" },
        commits: 0,
        session: LENS_SESSION,
      },
      {
        kind: "returned",
        result: { findings: [], previous: [] },
        commits: 0,
      },
    ],
  },
];

/**
 * A lens scenario whose `previous` doesn't cover the lens's earlier findings,
 * which fails the lens's result schema.
 */
function previousFailsSchema(
  name: string,
  told: LensScenario["told"],
  previous: LensResult["previous"],
  detail: string,
): LensScenario {
  const problem = { kind: "fails-schema", detail, block: "" } as const;
  const outcome: AgentCallOutcome<LensResult> = {
    kind: "no-result",
    problem,
    commits: 0,
    session: LENS_SESSION,
  };
  return {
    name,
    ...(told === undefined ? {} : { told }),
    replies: [{ reply: taggedLens({ findings: [], previous }) }],
    outcomes: [outcome],
    // The block is the reply's, which a runner that runs no lens hasn't.
    expected: { ...outcome, problem: { ...problem, block: anyText } },
  };
}

/** The findings that triage routes to the ledger story's polisher. */
const ROUTED: readonly Finding[] = [
  { ...injection, id: "security-1", lens: "security" },
  {
    id: "conventions-1",
    lens: "conventions",
    category: "convention",
    summary: "The ledger's writer isn't named for the glossary's term.",
    file: "ledger.txt",
    evidence: { source: "code", quote: "one line" },
    suggestedFix: "",
  },
];

/** The polisher's answer to the security finding. */
const FIXED_INJECTION = {
  findingId: "security-1",
  outcome: "fixed",
  reason: "The ledger's path is checked against the story id pattern.",
} as const;

/** The polisher's answer to the conventions finding. */
const DECLINED_NAMING = {
  findingId: "conventions-1",
  outcome: "declined",
  reason: "Renaming the writer would change files outside the story.",
} as const;

/** The polisher's dispositions, which answer each routed finding once. */
const COVERING = { dispositions: [FIXED_INJECTION, DECLINED_NAMING] };

/** A subject the polisher proposes for the commit of its fixes. */
const SUBJECT = "fix(accounting): check the ledger's story ids";

/** A polisher's result that fails its schema with a detail that holds `text`. */
function failsSchema(
  text: string,
  block: string,
): {
  outcome: AgentCallOutcome<PolisherResult>;
  expected: unknown;
} {
  const problem = { kind: "fails-schema", detail: text, block } as const;
  return {
    outcome: {
      kind: "no-result",
      problem,
      commits: 0,
      session: POLISHER_SESSION,
    },
    expected: {
      kind: "no-result",
      problem: { ...problem, detail: textContaining(text), block: anyText },
      commits: 0,
      session: POLISHER_SESSION,
    },
  };
}

const polisherScenarios: readonly PolisherScenario[] = [
  {
    name: "answers each routed finding, with its commits",
    replies: [{ reply: taggedPolisher(COVERING), commits: 1 }],
    outcomes: [{ kind: "returned", result: COVERING, commits: 1 }],
  },
  {
    name: "answers each routed finding, and proposes a subject for its commit",
    replies: [
      { reply: taggedPolisher({ ...COVERING, subject: SUBJECT }), commits: 1 },
    ],
    outcomes: [
      {
        kind: "returned",
        result: { ...COVERING, subject: SUBJECT },
        commits: 1,
      },
    ],
  },
  ...[
    {
      name: "misses a routed finding",
      dispositions: [FIXED_INJECTION],
      text: "no disposition for conventions-1",
    },
    {
      name: "answers a finding that wasn't routed",
      dispositions: [
        FIXED_INJECTION,
        DECLINED_NAMING,
        { ...FIXED_INJECTION, findingId: "security-9" },
      ],
      text: "security-9 isn't a routed finding",
    },
    {
      name: "answers a finding twice",
      dispositions: [
        FIXED_INJECTION,
        DECLINED_NAMING,
        { ...DECLINED_NAMING, outcome: "fixed" },
      ],
      text: "conventions-1 has 2 dispositions",
    },
    {
      name: "declines a finding with a blank reason",
      dispositions: [FIXED_INJECTION, { ...DECLINED_NAMING, reason: " " }],
      text: "→ at dispositions[1].reason",
    },
  ].map(({ name, dispositions, text }): PolisherScenario => {
    const { outcome, expected } = failsSchema(
      text,
      JSON.stringify({ dispositions }),
    );
    return {
      name,
      replies: [{ reply: taggedPolisher({ dispositions }) }],
      outcomes: [outcome],
      expected,
    };
  }),
  {
    name: "gives no result, then answers each routed finding on its result retry",
    replies: [{ reply: "Polished." }, { reply: taggedPolisher(COVERING) }],
    outcomes: [
      {
        kind: "no-result",
        problem: { kind: "missing" },
        commits: 0,
        session: POLISHER_SESSION,
      },
      { kind: "returned", result: COVERING, commits: 0 },
    ],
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
  ({
    arrange,
    arrangeRetry,
    arrangeFigures,
    arrangeFixer,
    arrangeLens,
    arrangePolisher,
  }) => {
    test.each(polisherScenarios)(
      "a polisher that $name",
      async (scenario) => {
        const runner = await arrangePolisher(scenario);

        const calls = await polish(runner, scenario.replies.length);

        expect(calls.at(-1)?.outcome).toEqual(
          scenario.expected ?? scenario.outcomes.at(-1),
        );
      },
      SANDBOX_TIMEOUT,
    );

    test(
      "numbers the polisher's agent calls in the sandbox's sequence, and its result retry resumes its session",
      async () => {
        const retried = polisherScenarios.at(-1);
        if (retried === undefined) throw new Error("No scenario to arrange.");
        const runner = await arrangePolisher(retried);

        const [first, retry] = await polish(runner, 2);

        expect({
          transcripts: [first?.transcript, retry?.transcript],
          sessions: [first?.session, retry?.session],
        }).toEqual({
          transcripts: [
            "ledger/1-polisher.transcript.jsonl",
            "ledger/2-polisher.transcript.jsonl",
          ],
          sessions: [POLISHER_SESSION, POLISHER_SESSION],
        });
      },
      SANDBOX_TIMEOUT,
    );

    test.each(lensScenarios)(
      "a lens that $name",
      async (scenario) => {
        const runner = await arrangeLens(scenario);

        const calls = await review(runner, scenario.replies.length, {
          ...lensInput,
          ...scenario.told,
        });

        expect(calls.at(-1)?.outcome).toEqual(
          scenario.expected ?? scenario.outcomes.at(-1),
        );
      },
      SANDBOX_TIMEOUT,
    );

    test(
      "numbers a lens's agent calls in the sandbox's sequence by the lens's name, and its result retry resumes its session",
      async () => {
        const retried = lensScenarios.at(-1);
        if (retried === undefined) throw new Error("No scenario to arrange.");
        const runner = await arrangeLens(retried);

        const [first, retry] = await review(runner, 2);

        expect({
          transcripts: [first?.transcript, retry?.transcript],
          sessions: [first?.session, retry?.session],
        }).toEqual({
          transcripts: [
            "ledger/1-security.transcript.jsonl",
            "ledger/2-security.transcript.jsonl",
          ],
          sessions: [LENS_SESSION, LENS_SESSION],
        });
      },
      SANDBOX_TIMEOUT,
    );

    test(
      "refuses to run a lens it added no copy for",
      async () => {
        const runner = await arrangeLens({
          name: "finds nothing",
          replies: [],
          outcomes: [],
        });
        const opening = await runner.openSandbox({
          id: "ledger",
          branch: STORY_BRANCH,
        });
        if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
        let running: Promise<unknown>;
        try {
          const added = await opening.sandbox.addLensCopies(["security"]);
          if (added.kind !== "added") throw new Error(JSON.stringify(added));
          running = added.copies.runLens("conventions", lensInput, SETTINGS);
          await running.catch(() => undefined);
          await added.copies.remove();
        } finally {
          await opening.sandbox.close();
        }

        await expect(running).rejects.toThrow(/conventions/u);
      },
      SANDBOX_TIMEOUT,
    );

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

    test.each(scenarios)(
      "an implementer that $name",
      async (scenario) => {
        const runner = await arrange(scenario);

        const call = await implementOnce(runner, input);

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
          const call = await opening.sandbox.runImplementer(input, SETTINGS);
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

    test.each(figuresScenarios)(
      "what $name took",
      async (scenario) => {
        const runner = await arrangeFigures(scenario);

        const calls = await runCalls(runner, scenario.calls.length);

        expect(calls.at(-1)).toEqual(
          scenario.expected ?? scenario.calls.at(-1),
        );
      },
      SANDBOX_TIMEOUT,
    );
  },
);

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

describe("SandcastleAgentRunner, the polisher", () => {
  test(
    "runs the polisher in the story's clone, in a fresh session, with its step settings and no tool disallowed",
    async () => {
      const { runner, stub, sandboxProvider } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          stream: [{ text: taggedPolisher(COVERING) }],
        },
      ]);

      await polish(runner, 1, {
        model: "claude-stub-5",
        effort: "high",
        maxTurns: 80,
        compactAt: 180_000,
      });

      const [invocation] = await stub.invocations();
      const args = invocation?.args ?? [];
      expect({
        cwd: invocation?.cwd,
        resume: flagValue(args, "--resume"),
        disallowed: flagValue(args, "--disallowedTools"),
        flags: stepFlags(args),
      }).toEqual({
        cwd: path.join(sandboxProvider.root, "s", "ledger", "repo"),
        resume: undefined,
        disallowed: undefined,
        flags: {
          model: "claude-stub-5",
          effort: "high",
          maxTurns: "80",
          maxBudgetUsd: undefined,
          settings: {
            autoCompactWindow: 180_000,
            hooks: {
              PreCompact: [
                { hooks: [{ type: "command", command: PRE_COMPACT_HOOK }] },
              ],
            },
          },
        },
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the polisher's commits reach the story branch on the host",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          commits: [
            {
              message: "fix(ledger): check the story's id",
              files: { "ledger.txt": "one checked line per agent call\n" },
            },
          ],
          stream: [{ text: taggedPolisher(COVERING) }],
        },
      ]);

      const [call] = await polish(runner, 1);

      expect(call?.outcome).toEqual({
        kind: "returned",
        result: COVERING,
        commits: 1,
      });
      expect(await repo.git("log", "-1", "--format=%s", STORY_BRANCH)).toBe(
        "fix(ledger): check the story's id",
      );
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the polisher's prompt holds the story with its criteria, each finding, the story's changes, the fast checks, and how to work",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          stream: [{ text: taggedPolisher(COVERING) }],
        },
      ]);

      await polish(runner, 1);

      const prompt = await onlyPrompt(stub);
      for (const text of [
        LEDGER_STORY,
        "Every agent call's time and tokens go in the ledger.",
        "- Each agent call appends one line to the ledger.",
        '<finding id="security-1">',
        "The security lens found a security problem: The ledger's path comes from the story's id unchecked.",
        "It's about `src/ledger.ts:12-18`.",
        "<evidence>\npath.join(root, story.id)\n</evidence>",
        "The lens suggests: Check the id against the story id pattern.",
        '<finding id="conventions-1">',
        `since its base commit, ${lensInput.changes.base}:\n\n- \`ledger.txt\`: +1 -0`,
        "- `types`: `npm run typecheck`",
        "never add scope",
        "never start a subject with `[`",
        "never put a `---` line in a message body",
        "Don't switch branches, and don't push.",
        "drain discards what you leave uncommitted",
        "<polisher-result>",
      ]) {
        expect(prompt).toContain(text);
      }
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "saves what the polisher leaves uncommitted as its leftovers",
    async () => {
      const { runner, logs } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          uncommitted: { "notes/polish.txt": "Left by the polisher.\n" },
          stream: [{ text: taggedPolisher(COVERING) }],
        },
      ]);

      const [call] = await polish(runner, 1);

      expect(call?.leftovers).toBe("ledger/1-polisher.uncommitted.patch");
      expect(
        await readFile(
          path.join(logs, "ledger", "1-polisher.uncommitted.patch"),
          "utf8",
        ),
      ).toContain("+Left by the polisher.");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a result retry of the polisher's resumes its session, and says which finding its dispositions miss",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          sessionId: POLISHER_SESSION,
          stream: [
            { text: taggedPolisher({ dispositions: [FIXED_INJECTION] }) },
          ],
        },
        {
          promptContains: RETRY_TEXT,
          stream: [{ text: taggedPolisher(COVERING) }],
        },
      ]);

      const [, retry] = await polish(runner, 2);

      const [, invocation] = await stub.invocations();
      expect(retry?.outcome.kind).toBe("returned");
      expect(flagValue(invocation?.args ?? [], "--resume")).toBe(
        POLISHER_SESSION,
      );
      for (const text of [
        "Structured output tag <polisher-result> failed schema validation",
        "✖ no disposition for conventions-1\n  → at dispositions",
        "Emit only a corrected <polisher-result> block.",
      ]) {
        expect(invocation?.prompt).toContain(text);
      }
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, the feature review", () => {
  test(
    "runs a lens in a copy of its own in the feature review's sandbox, and saves its transcript under the sandbox's id",
    async () => {
      const { runner, repo, stub, sandboxProvider, logs } =
        await sandcastleRunner([
          {
            promptContains: FEATURE_COMPLETENESS_TEXT,
            stream: [{ text: taggedLens(NOTHING_FOUND) }],
          },
        ]);

      const call = await featureReview(runner, repo, (sandbox) =>
        reviewFeature(sandbox, "completeness"),
      );

      const [invocation] = await stub.invocations();
      expect({
        cwd: invocation?.cwd,
        outcome: call.outcome,
        transcript: call.transcript,
      }).toEqual({
        cwd: path.join(
          sandboxProvider.root,
          "s",
          FEATURE_REVIEW_SANDBOX,
          "lenses",
          "completeness",
        ),
        outcome: { kind: "returned", result: NOTHING_FOUND, commits: 0 },
        transcript: "_feature-review/1-completeness.transcript.jsonl",
      });
      expect(
        existsSync(
          path.join(logs, "_feature-review", "1-completeness.transcript.jsonl"),
        ),
      ).toBe(true);
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the completeness lens's prompt holds the feature, its role and focus in the feature review, the feature's changes, and each full check's run, and no story",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains: FEATURE_COMPLETENESS_TEXT,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      await featureReview(runner, repo, (sandbox) =>
        reviewFeature(sandbox, "completeness"),
      );

      const prompt = await onlyPrompt(stub);
      for (const text of [
        FEATURE_COMPLETENESS_TEXT,
        FEATURE_BLOCK,
        "Check the feature's changes against the feature's description.",
        "`acceptance gap`",
        "`test gap`",
        "`feature description`",
        `The feature changed these files since its base commit, ${lensInput.changes.base}:\n\n- \`ledger.txt\`: +1 -0`,
        '<check name="tests">',
        "It passed. Its output:\n\n<output>\n1 passed\n</output>",
        "`previous` stays empty.",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("<story>");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the security lens's prompt in the feature review has the security lens's focus",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains:
            "You are drain's security lens for the feature review.",
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      await featureReview(runner, repo, (sandbox) =>
        reviewFeature(sandbox, "security"),
      );

      const prompt = await onlyPrompt(stub);
      expect(prompt).toContain("Look for security problems in the changes");
      expect(prompt).not.toContain("<story>");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the polisher's prompt holds the feature, each finding and the feature's changes, and asks for a subject, which its result keeps",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains: "You are the feature review's polisher",
          commits: [
            {
              message: "fix(accounting): check the story's id",
              files: { "ledger.txt": "one checked line per agent call\n" },
            },
          ],
          stream: [{ text: taggedPolisher({ ...COVERING, subject: SUBJECT }) }],
        },
      ]);

      const call = await featureReview(runner, repo, (sandbox) =>
        sandbox.runPolisher(
          {
            feature: ACCOUNTING,
            findings: ROUTED,
            changes: lensInput.changes,
            fastChecks: polisherInput.fastChecks,
          },
          SETTINGS,
        ),
      );

      const prompt = await onlyPrompt(stub);
      for (const text of [
        FEATURE_BLOCK,
        '<finding id="security-1">',
        '<finding id="conventions-1">',
        `The feature changed these files since its base commit, ${lensInput.changes.base}:`,
        "- `types`: `npm run typecheck`",
        "never add scope",
        "`subject`",
        "<polisher-result>",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("<story>");
      expect(call.outcome).toEqual({
        kind: "returned",
        result: { ...COVERING, subject: SUBJECT },
        commits: 1,
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the fixer's prompt holds the feature, the full checks and each failing check, and no story",
    async () => {
      const { runner, repo, stub } = await sandcastleRunner([
        {
          promptContains: "You are the feature review's fixer",
          stream: [{ text: "Fixed." }],
        },
      ]);

      await featureReview(runner, repo, (sandbox) =>
        sandbox.runFixer(
          {
            feature: ACCOUNTING,
            fullChecks: FULL_CHECKS,
            failing: fixerInput.failing,
          },
          SETTINGS,
        ),
      );

      const prompt = await onlyPrompt(stub);
      for (const text of [
        FEATURE_BLOCK,
        "- `types`: `npm run typecheck`\n- `tests`: `npm test`",
        '<failing-check name="tests">',
        "Don't weaken, skip or delete a test or a check",
        "no structured result",
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("<story>");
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

      const call = await implementOnce(runner, input);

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
        ...input,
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
        ...input,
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
        ...input,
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

      await implementOnce(runner, input);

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
        ...input,
        story: { ...input.story, text },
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

      await implementOnce(runner, input);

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

      const call = await implementOnce(runner, input);

      expect(call).toMatchObject({
        kind: "returned",
        result: { summary: "Each agent call appends a line to ledger.txt." },
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, after each agent call", () => {
  test(
    "the call's stream is saved line for line as its transcript, in the story run's logs",
    async () => {
      const { runner, logs } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          stream: [
            { text: "Reading the story." },
            { compaction: {} },
            { text: tagged(done) },
          ],
        },
      ]);

      const [call] = await runCalls(runner, 1);

      const text = await readFile(
        path.join(logs, "ledger", "1-implementer.transcript.jsonl"),
        "utf8",
      );
      expect(call?.transcript).toBe("ledger/1-implementer.transcript.jsonl");
      expect(text.endsWith("}\n")).toBe(true);
      expect(
        text
          .slice(0, -1)
          .split("\n")
          .map((line): unknown => JSON.parse(line)),
      ).toMatchObject([
        { type: "system", subtype: "init", session_id: LEDGER_SESSION },
        {
          type: "assistant",
          message: { content: [{ text: "Reading the story." }] },
        },
        { type: "system", subtype: "compact_boundary" },
        { type: "assistant", message: { content: [{ text: tagged(done) }] } },
        { type: "result", result: tagged(done), session_id: LEDGER_SESSION },
      ]);
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "what the implementer leaves uncommitted is saved as a patch in the story run's logs, then discarded, and ignored files stay",
    async () => {
      const { runner, repo, sandboxProvider, logs } = await sandcastleRunner(
        [
          {
            promptContains: LEDGER_STORY,
            commits: [LEDGER_COMMIT],
            uncommitted: { ...LEFTOVERS, [IGNORED]: "module.exports = 1;\n" },
            stream: [{ text: tagged(done) }],
          },
        ],
        { committed: { ".gitignore": "node_modules/\n" } },
      );
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let ignoredStayed: boolean;
      try {
        await opening.sandbox.runImplementer(input, SETTINGS);
        ignoredStayed = existsSync(
          path.join(sandboxProvider.root, "s", "ledger", "repo", IGNORED),
        );
      } finally {
        await opening.sandbox.close();
      }
      const worktreeKept = (
        await repo.git("worktree", "list", "--porcelain")
      ).includes(".sandcastle");
      const storyBranchChanges = await repo.git(
        "diff",
        "--name-only",
        "main",
        STORY_BRANCH,
      );

      // The patch puts the leftovers back, byte for byte, on the story branch.
      const tree = path.join(await tempFolder("drain-apply-"), "tree");
      await repo.git(
        "worktree",
        "add",
        "--quiet",
        "--detach",
        tree,
        STORY_BRANCH,
      );
      await repo.git(
        "-C",
        tree,
        "apply",
        path.join(logs, "ledger", "1-implementer.uncommitted.patch"),
      );
      expect({
        ignoredStayed,
        worktreeKept,
        storyBranchChanges,
        applied: await base64Files(tree, Object.keys(LEFTOVERS)),
        ignoredApplied: existsSync(path.join(tree, IGNORED)),
      }).toEqual({
        ignoredStayed: true,
        worktreeKept: false,
        storyBranchChanges: "ledger.txt",
        applied: Object.fromEntries(
          Object.entries(LEFTOVERS).map(([file, content]) => [
            file,
            typeof content === "string"
              ? Buffer.from(content).toString("base64")
              : content.base64,
          ]),
        ),
        ignoredApplied: false,
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a second agent call in the sandbox brings its commit home, after the first left work uncommitted",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [LEDGER_COMMIT],
          uncommitted: LEFTOVERS,
          stream: [{ text: tagged(done) }],
        },
        {
          promptContains: LEDGER_STORY,
          matchesBefore: 1,
          commits: [
            {
              message: "feat(ledger): sum the ledger",
              files: { "total.txt": "one total\n" },
            },
          ],
          stream: [{ text: tagged(done) }],
        },
      ]);
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let second: AgentCallOutcome<ImplementerResult>;
      try {
        await opening.sandbox.runImplementer(input, SETTINGS);
        ({ outcome: second } = await opening.sandbox.runImplementer(
          input,
          SETTINGS,
        ));
      } finally {
        await opening.sandbox.close();
      }

      expect({
        second: second.kind === "returned" && second.commits,
        storyBranchChanges: await repo.git(
          "diff",
          "--name-only",
          "main",
          STORY_BRANCH,
        ),
        worktreeKept: (
          await repo.git("worktree", "list", "--porcelain")
        ).includes(".sandcastle"),
      }).toEqual({
        second: 1,
        storyBranchChanges: "ledger.txt\ntotal.txt",
        worktreeKept: false,
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, after a failed agent call", () => {
  test(
    "the call's commits reach the story branch on the host before the sandbox closes, with no other agent call",
    async () => {
      const commands: string[] = [];
      const { runner, repo, stub } = await sandcastleRunner(
        [
          {
            promptContains: LEDGER_STORY,
            commits: [LEDGER_COMMIT],
            stream: [{ text: "Interrupted." }],
            exitCode: 1,
          },
        ],
        { onExec: (command) => commands.push(command) },
      );
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let call: AgentCallOutcome<ImplementerResult>;
      let storyBranchChanges: string;
      try {
        ({ outcome: call } = await opening.sandbox.runImplementer(
          input,
          SETTINGS,
        ));
        storyBranchChanges = await repo.git(
          "diff",
          "--name-only",
          "main",
          STORY_BRANCH,
        );
      } finally {
        await opening.sandbox.close();
      }

      expect({
        call: call.kind,
        storyBranchChanges,
        claudeRuns: (await stub.invocations()).length,
        agentCalls: commands.filter(isAgentCall).length,
      }).toEqual({
        call: "failed",
        storyBranchChanges: "ledger.txt",
        claudeRuns: 1,
        agentCalls: 1,
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, after an early end", () => {
  test(
    "the call's commits reach the story branch on the host before the sandbox closes",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [LEDGER_COMMIT],
          stream: [{ text: "Still working on the ledger." }],
          result: TURN_LIMIT,
        },
      ]);
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let call: AgentCallOutcome<ImplementerResult>;
      let storyBranchChanges: string;
      try {
        ({ outcome: call } = await opening.sandbox.runImplementer(
          input,
          SETTINGS,
        ));
        storyBranchChanges = await repo.git(
          "diff",
          "--name-only",
          "main",
          STORY_BRANCH,
        );
      } finally {
        await opening.sandbox.close();
      }

      expect({ call, storyBranchChanges }).toEqual({
        call: { kind: "ended-early", terminalReason: "max_turns" },
        storyBranchChanges: "ledger.txt",
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, when the host is out of step", () => {
  test(
    "the sandbox's commits are saved as a patch series in the story run's logs, which the reason names",
    async () => {
      const { runner, repo, logs } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [STEP_1],
          stream: [{ text: tagged(done) }],
        },
      ]);

      const call = await implementOnce(
        withHostChange(runner, repo, "untracked"),
        input,
      );

      const series = path.join(
        logs,
        "ledger",
        "1-implementer.sandbox-commits.patch",
      );
      expect(call).toEqual({
        kind: "out-of-step",
        reason: textContaining(path.relative(repo.path, series)),
      });
      const text = await readFile(series, "utf8");
      expect(text).toContain(STEP_1.message);
      expect(text).toContain("diff --git a/ledger-1.txt b/ledger-1.txt");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a failed call whose commits can't be brought back leaves the host out of step",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [STEP_1],
          stream: [{ text: "Interrupted." }],
          exitCode: 1,
        },
      ]);

      const call = await implementOnce(
        withHostChange(runner, repo, "untracked"),
        input,
      );

      expect(call).toEqual({ kind: "out-of-step", reason: anyText });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a commit on the story branch on the host that the sandbox never saw leaves the host out of step, and stops nothing",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          commits: [STEP_1],
          stream: [{ text: tagged(done) }],
        },
      ]);

      // sandcastle's sync then fails with an error of its own.
      const call = await implementOnce(
        withHostChange(runner, repo, "committed"),
        input,
      );

      expect(call).toEqual({ kind: "out-of-step", reason: anyText });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, in the target repo", () => {
  test.each([
    [
      "has no info/exclude",
      undefined,
      ".sandcastle/\n.sandcastle-drain/runs/\n",
    ],
    [
      "ends its info/exclude without a newline",
      "# mine\n*.log",
      "# mine\n*.log\n.sandcastle/\n.sandcastle-drain/runs/\n",
    ],
    [
      "excludes .sandcastle/ already, on a CRLF line with spaces",
      "# mine\r\n  .sandcastle/ \r\n",
      "# mine\r\n  .sandcastle/ \r\n.sandcastle-drain/runs/\n",
    ],
    [
      "excludes both already, on CRLF lines with spaces",
      "  .sandcastle-drain/runs/ \r\n# mine\r\n  .sandcastle/ \r\n",
      "  .sandcastle-drain/runs/ \r\n# mine\r\n  .sandcastle/ \r\n",
    ],
  ])(
    "adds .sandcastle/ and .sandcastle-drain/runs/ to info/exclude once, after what's there, when the repo %s",
    async (_, before, after) => {
      const { repo, stub, sandboxProvider, logs } = await sandcastleRunner([]);
      const exclude = await excludeFile(repo);
      if (before === undefined) {
        await rm(path.dirname(exclude), { recursive: true, force: true });
      } else {
        await writeFile(exclude, before);
      }

      // Two drains, each with a runner of its own.
      const runners = [1, 2].map(
        () =>
          new SandcastleAgentRunner({
            root: repo.path,
            sandboxProvider,
            logs,
            now: tickingClock(),
          }),
      );
      for (const runner of runners) {
        const opening = await runner.openSandbox({
          id: "ledger",
          branch: STORY_BRANCH,
        });
        if (opening.kind === "opened") await opening.sandbox.close();
      }

      expect(await readFile(exclude, "utf8")).toBe(after);
      expect(await stub.invocations()).toEqual([]);
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "leaves the repo's status clean, and no worktree, once a story's sandbox closes",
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

      await implementOnce(runner, input);

      expect(await repo.git("status", "--porcelain")).toBe("");
      expect(await repo.git("worktree", "list", "--porcelain")).not.toContain(
        ".sandcastle",
      );
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, when a sandbox won't open", () => {
  test(
    "reports a story branch that's checked out in another worktree",
    async () => {
      const { runner, repo } = await sandcastleRunner([]);
      const elsewhere = path.join(await tempFolder("drain-elsewhere-"), "tree");
      await repo.git("worktree", "add", "--quiet", elsewhere, STORY_BRANCH);

      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });

      expect(opening).toEqual({
        kind: "unavailable",
        reason: expect.stringContaining(
          `Branch '${STORY_BRANCH}' is already checked out`,
        ) as unknown,
      });
      expect(opening.kind === "unavailable" && opening.reason).not.toContain(
        "\n",
      );
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, with a step's settings", () => {
  test(
    "passes the step's model, effort, limits and compaction window, with the PreCompact hook, on the implementer's agent call and on its result retry",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          stream: [{ text: "I'm done." }],
        },
        { promptContains: RETRY_TEXT, stream: [{ text: tagged(done) }] },
      ]);

      await implementAndRetry(runner, 1, {
        model: "claude-stub-5",
        effort: "max",
        maxTurns: 40,
        maxBudgetUsd: 2.5,
        compactAt: 250_000,
      });

      const passed = {
        model: "claude-stub-5",
        effort: "max",
        maxTurns: "40",
        maxBudgetUsd: "2.5",
        settings: {
          autoCompactWindow: 250_000,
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

  test(
    "passes no turn limit or budget for a step that sets neither",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);

      await implementOnce(runner, input, {
        model: "claude-stub-5",
        effort: "low",
        compactAt: 100_000,
      });

      const [invocation] = await stub.invocations();
      const args = invocation?.args ?? [];
      expect({
        maxTurns: args.includes("--max-turns"),
        maxBudgetUsd: args.includes("--max-budget-usd"),
        effort: flagValue(args, "--effort"),
      }).toEqual({ maxTurns: false, maxBudgetUsd: false, effort: "low" });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "the PreCompact hook prints the compaction instructions in the sandbox's shell",
    async () => {
      const { runner, repo, stub, sandboxProvider } = await sandcastleRunner([
        { promptContains: LEDGER_STORY, stream: [{ text: tagged(done) }] },
      ]);
      await implementOnce(runner, input);
      const [invocation] = await stub.invocations();
      const command = HOOKED.parse(stepFlags(invocation?.args ?? []).settings)
        .hooks.PreCompact[0].hooks[0].command;
      const sandbox = await createSandbox({
        branch: STORY_BRANCH,
        cwd: repo.path,
        sandbox: sandboxProvider.forStory("ledger"),
      });
      // Registered after the temp folders, so it runs before they are removed.
      onTestFinished(async () => {
        await sandbox.close();
      });

      const { stdout, exitCode } = await sandbox.exec(command);

      expect({ stdout, exitCode }).toEqual({
        stdout: `${COMPACT_INSTRUCTIONS}\n`,
        exitCode: 0,
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleAgentRunner, in a lens copy", () => {
  test(
    "runs a lens in a copy of its own beside the story's clone, with Edit, Write and NotebookEdit disallowed, and its command enters the copy right after drain's marker",
    async () => {
      const commands: string[] = [];
      const { runner, stub, sandboxProvider } = await sandcastleRunner(
        [
          {
            promptContains: SECURITY_TEXT,
            stream: [{ text: taggedLens(NOTHING_FOUND) }],
          },
        ],
        { onExec: (command) => commands.push(command) },
      );

      await review(runner, 1);

      const [invocation] = await stub.invocations();
      const [marker, entry] = (commands.find(isAgentCall) ?? "").split("\n");
      const enters: unknown = expect.stringMatching(
        /^cd '[^']*\/s\/ledger\/lenses\/security' \|\| \{/u,
      );
      expect({
        cwd: invocation?.cwd,
        disallowed: flagValue(invocation?.args ?? [], "--disallowedTools"),
        marker,
        entry,
      }).toEqual({
        cwd: path.join(
          sandboxProvider.root,
          "s",
          "ledger",
          "lenses",
          "security",
        ),
        disallowed: "Edit,Write,NotebookEdit",
        marker: AGENT_CALL_MARKER,
        entry: enters,
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a lens's prompt holds the story with its criteria, the lens's focus, the story's changes, and each full check's command and output",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      await review(runner, 1);

      const prompt = await onlyPrompt(stub);
      for (const text of [
        LEDGER_STORY,
        "Every agent call's time and tokens go in the ledger.",
        "- Each agent call appends one line to the ledger.",
        "Look for security problems in the changes",
        `since its base commit, ${lensInput.changes.base}:\n\n- \`ledger.txt\`: +1 -0`,
        "<diff>\ndiff --git a/ledger.txt b/ledger.txt\n--- /dev/null\n+++ b/ledger.txt\n+one line\n</diff>",
        '<check name="tests">',
        "<command>\nnpm test\n</command>",
        "It passed. Its output:\n\n<output>\n1 passed\n</output>",
      ]) {
        expect(prompt).toContain(text);
      }
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a re-review lens's prompt holds the changes since the commit the previous round reviewed, and each of its earlier findings with the polisher's disposition",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          stream: [
            {
              text: taggedLens({
                findings: [],
                previous: [
                  { id: "security-1", resolved: true },
                  { id: "security-2", resolved: true },
                ],
              }),
            },
          ],
        },
      ]);

      await review(runner, 1, { ...lensInput, ...RE_REVIEW });

      const prompt = await onlyPrompt(stub);
      for (const text of [
        `Since the previous review round, which reviewed commit \`${lensInput.changes.base}\`, the story changed these files:\n\n- \`ledger.txt\`: +1 -0`,
        "Report only problems in the changes above, each once.",
        "Answer each exactly once in `previous`, by its id",
        "<finding id=\"security-1\">\nThe security lens found a security problem: The ledger's path comes from the story's id unchecked.",
        "</finding>\n\nThe polisher fixed it: The id is checked against the story id pattern.",
        '<finding id="security-2">\nThe security lens found a test gap: Nothing tests a story id with a slash.\n</finding>\n\nThe polisher declined it: The story\'s ids have no slashes.',
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("`previous` stays empty.");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a lens's prompt in a story's first round says previous stays empty",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      await review(runner, 1);

      const prompt = await onlyPrompt(stub);
      expect({
        empty: prompt.includes("`previous` stays empty."),
        earlier: prompt.includes("<finding id="),
        sincePrevious: prompt.includes("the previous review round"),
      }).toEqual({ empty: true, earlier: false, sincePrevious: false });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a result retry of a lens's resumes its session, and says which earlier finding its previous misses",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          sessionId: LENS_SESSION,
          stream: [
            {
              text: taggedLens({
                findings: [],
                previous: [{ id: "security-1", resolved: true }],
              }),
            },
          ],
        },
        {
          promptContains: RETRY_TEXT,
          stream: [
            {
              text: taggedLens({
                findings: [],
                previous: [
                  { id: "security-1", resolved: true },
                  { id: "security-2", resolved: false },
                ],
              }),
            },
          ],
        },
      ]);

      const [, retry] = await review(runner, 2, {
        ...lensInput,
        ...RE_REVIEW,
      });

      const [, invocation] = await stub.invocations();
      expect(retry?.outcome.kind).toBe("returned");
      expect(flagValue(invocation?.args ?? [], "--resume")).toBe(LENS_SESSION);
      for (const text of [
        "Structured output tag <lens-result> failed schema validation",
        "✖ no answer for security-2\n  → at previous",
        "Emit only a corrected <lens-result> block.",
      ]) {
        expect(invocation?.prompt).toContain(text);
      }
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "runs every lens at once in one sandbox, numbered in the order they started",
    async () => {
      const { runner } = await sandcastleRunner(
        LENSES.map((lens) => ({
          promptContains: `You are drain's ${lens} lens.`,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        })),
      );

      const calls = await withLensCopies(runner, LENSES, async (copies) =>
        Promise.all(
          LENSES.map(async (lens) => copies.runLens(lens, lensInput, SETTINGS)),
        ),
      );

      expect(
        calls.map(({ outcome, transcript }) => [outcome.kind, transcript]),
      ).toEqual(
        LENSES.map((lens, index) => [
          "returned",
          `ledger/${index + 1}-${lens}.transcript.jsonl`,
        ]),
      );
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "saves what a lens commits and writes in its copy as one patch, resets the copy to its base, and leaves the story as it was",
    async () => {
      const { runner, repo, sandboxProvider, logs } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          commits: [PROBE_COMMIT],
          uncommitted: { "README.md": "# Probed\n" },
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);
      const storyTip = await repo.git("rev-parse", STORY_BRANCH);
      const folder = path.join(sandboxProvider.root, "s", "ledger");

      const seen = await withLensCopies(
        runner,
        ["security"],
        async (copies) => {
          const { outcome, leftovers } = await copies.runLens(
            "security",
            lensInput,
            SETTINGS,
          );
          return {
            outcome: outcome.kind,
            leftovers,
            base: copies.sandboxHead,
            copy: await stateOf(repo, path.join(folder, "lenses", "security")),
            clone: await stateOf(repo, path.join(folder, "repo")),
          };
        },
      );

      const tree = path.join(await tempFolder("drain-apply-"), "tree");
      await repo.git(
        "worktree",
        "add",
        "--quiet",
        "--detach",
        tree,
        STORY_BRANCH,
      );
      await repo.git(
        "-C",
        tree,
        "apply",
        path.join(logs, "ledger", "1-security.leftovers.patch"),
      );
      expect({
        ...seen,
        storyTip: await repo.git("rev-parse", STORY_BRANCH),
        applied: await base64Files(tree, ["probe.txt", "README.md"]),
      }).toEqual({
        outcome: "returned",
        leftovers: "ledger/1-security.leftovers.patch",
        base: storyTip,
        copy: { head: storyTip, status: "" },
        clone: { head: storyTip, status: "" },
        storyTip,
        applied: {
          "probe.txt": Buffer.from("probing\n").toString("base64"),
          "README.md": Buffer.from("# Probed\n").toString("base64"),
        },
      });
    },
    SANDBOX_TIMEOUT,
  );

  test.each([
    {
      name: "writes into the story's clone",
      call: { uncommitted: { "../../repo/sneaky.txt": "sneaky\n" } },
      reason: textContaining("it changed the sandbox's clone: sneaky.txt"),
    },
    {
      name: "moves the story branch",
      call: {
        commits: [PROBE_COMMIT],
        git: [["update-ref", `refs/heads/${STORY_BRANCH}`, "HEAD"]],
      },
      // sandcastle brings the commit to the host.
      reason: textContaining(
        "sandcastle brought a commit from its run to the sandbox's branch",
      ),
    },
  ])(
    "a lens that $name leaves its branch out of step",
    async ({ call, reason }) => {
      const { runner } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          ...call,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      const [made] = await review(runner, 1);

      expect(made?.outcome).toEqual({ kind: "out-of-step", reason });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "adds no copy if one can't be added, such as when a file sits at its path, and says why",
    async () => {
      const { runner, repo, sandboxProvider } = await sandcastleRunner([]);
      const folder = path.join(sandboxProvider.root, "s", "ledger");
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let seen: unknown;
      try {
        await mkdir(path.join(folder, "lenses"), { recursive: true });
        await writeFile(path.join(folder, "lenses", "conventions"), "Mine.\n");
        seen = {
          added: await opening.sandbox.addLensCopies([
            "completeness",
            "conventions",
            "security",
          ]),
          worktrees: await worktreeNames(repo, path.join(folder, "repo")),
        };
      } finally {
        await opening.sandbox.close();
      }

      expect(seen).toEqual({
        added: { kind: "failed", reason: textContaining("already exists") },
        worktrees: ["repo"],
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "removes every copy, which leaves the story's clone its only worktree",
    async () => {
      const { runner, repo, sandboxProvider } = await sandcastleRunner([]);
      const clone = path.join(sandboxProvider.root, "s", "ledger", "repo");
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let worktrees: unknown;
      try {
        const added = await opening.sandbox.addLensCopies(LENSES);
        if (added.kind !== "added") throw new Error(JSON.stringify(added));
        const before = await worktreeNames(repo, clone);
        await added.copies.remove();
        worktrees = { before, after: await worktreeNames(repo, clone) };
      } finally {
        await opening.sandbox.close();
      }

      expect(worktrees).toEqual({
        before: ["repo", ...LENSES],
        after: ["repo"],
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "adds the copies again for a re-review, from the sandbox's commit after the polish, and the polish's changes in a copy since the first copies' commit are those on the host since the story's tip then",
    async () => {
      const { runner, repo, sandboxProvider } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          commits: [
            {
              message: "fix(ledger): check the story's id",
              files: { "polished.txt": "polished\n" },
            },
          ],
          stream: [{ text: taggedPolisher(COVERING) }],
        },
      ]);
      const copy = path.join(
        sandboxProvider.root,
        "s",
        "ledger",
        "lenses",
        "security",
      );
      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      let seen: unknown;
      try {
        const { sandbox } = opening;
        const first = await sandbox.addLensCopies(["security"]);
        if (first.kind !== "added") throw new Error(JSON.stringify(first));
        const reviewed = await repo.git("rev-parse", STORY_BRANCH);
        await first.copies.remove();
        await sandbox.runPolisher(polisherInput, SETTINGS);
        const second = await sandbox.addLensCopies(["security"]);
        if (second.kind !== "added") throw new Error(JSON.stringify(second));
        try {
          seen = {
            moved: second.copies.sandboxHead !== first.copies.sandboxHead,
            inCopy: await repo.git(
              "-C",
              copy,
              "diff",
              "--name-only",
              first.copies.sandboxHead,
              "HEAD",
            ),
            onHost: await repo.git(
              "diff",
              "--name-only",
              reviewed,
              STORY_BRANCH,
            ),
          };
        } finally {
          await second.copies.remove();
        }
      } finally {
        await opening.sandbox.close();
      }

      expect(seen).toEqual({
        moved: true,
        inCopy: "polished.txt",
        onHost: "polished.txt",
      });
    },
    SANDBOX_TIMEOUT,
  );
});

describe("drain's agent-call wrapper, through sandcastle", () => {
  test(
    "an agent call's variables reach the agent as they were given",
    async () => {
      // No value starts with / or looks like C:/, which MSYS on Windows
      // rewrites on the way to node.exe.
      const variables = {
        DRAIN_QUOTES: `it's "quoted" 'twice'`,
        DRAIN_DOLLARS: "$HOME, ${HOME} and $(echo no)",
        DRAIN_BACKTICKS: "`echo no`",
        DRAIN_BACKSLASH: String.raw`back\slash\n`,
        DRAIN_SPACES: " two  spaces ",
        DRAIN_NEWLINE: "one\ntwo\n",
        DRAIN_EMPTY: "",
      };
      const repo = await createScratchRepo();
      const stub = await installStubClaude({
        calls: [{ promptContains: "Implement the story" }],
      });
      const sandboxProvider = await createTestSandboxProvider({
        root: await tempFolder("drain-root-"),
        stubBinDir: stub.binDir,
      });
      const sandbox = await createSandbox({
        branch: STORY_BRANCH,
        baseBranch: "main",
        cwd: repo.path,
        sandbox: sandboxProvider.forStory("ledger"),
      });
      // Registered after the temp folders, so it runs before they are removed.
      onTestFinished(async () => {
        await sandbox.close();
      });

      await sandbox.run({
        agent: asAgentCall(claudeCode("claude-stub-5"), variables),
        prompt: "Implement the story.",
        logging: {
          type: "file",
          path: path.join(sandboxProvider.root, "sandcastle.log"),
        },
      });

      const [invocation] = await stub.invocations();
      const env: Readonly<Record<string, string>> = invocation?.env ?? {};
      expect(
        Object.fromEntries(
          Object.keys(variables).map((name) => [name, env[name]]),
        ),
      ).toEqual(variables);
    },
    SANDBOX_TIMEOUT,
  );
});

/** The commit the ledger story's implementer makes, in most tests. */
const LEDGER_COMMIT = {
  message: "feat(ledger): record every agent call",
  files: { "ledger.txt": "one line per agent call\n" },
};

/** A commit a lens makes in its copy, which must never reach the story. */
const PROBE_COMMIT = {
  message: "test: probe the ledger",
  files: { "probe.txt": "probing\n" },
};

/** The first commit the shared suite's implementer makes. */
const STEP_1 = {
  message: "feat(ledger): step 1",
  files: { "ledger-1.txt": "step 1\n" },
};

/**
 * What an implementer leaves uncommitted: an edit to a tracked file, with
 * CRLF, a new text file, a binary file with NULs, and Latin-1 text.
 */
const LEFTOVERS = {
  "README.md": "# Scratch repo\r\nEdited, with CRLF.\r\n",
  "notes/todo.txt": "Left behind.\n",
  "data/blob.bin": {
    base64: Buffer.from([0x00, 0x01, 0xfe, 0xff, 0x00]).toString("base64"),
  },
  // "café\n" in Latin-1, which isn't valid UTF-8.
  "notes/latin1.txt": {
    base64: Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]).toString("base64"),
  },
} as const;

/** A file that the target repo's .gitignore ignores, in tests that commit one. */
const IGNORED = "node_modules/pkg/index.js";

/** The full checks the ledger story's fixer is told of. */
const FULL_CHECKS: readonly Check[] = [
  { name: "types", command: "npm run typecheck" },
  { name: "tests", command: "npm test" },
];

/** A full check's run that failed with this exit code and output. */
function failingRun(name: string, exitCode: number, output: string): CheckRun {
  const check = FULL_CHECKS.find((each) => each.name === name);
  if (check === undefined) throw new Error(`No full check named ${name}.`);
  return {
    check,
    tier: "full",
    startedAt: CLOCK_START,
    durationMs: 1_000,
    outcome: { kind: "failed", exitCode },
    output,
    log: `ledger/1-full-${name}.log`,
  };
}

/** What the ledger story's fixer is told: its tests fail. */
const fixerInput: FixerInput = {
  story: input.story,
  fullChecks: FULL_CHECKS,
  failing: [
    failingRun(
      "tests",
      1,
      "FAIL src/ledger.test.ts > appends a line\nAssertionError: expected '' to be 'one line'\n",
    ),
  ],
};

/**
 * What the ledger story's lenses are told: the story added `ledger.txt`, and
 * its tests pass.
 */
const lensInput: LensInput = {
  story: input.story,
  round: 1,
  numberFrom: 1,
  earlier: [],
  changes: {
    base: "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
    head: "9d1c2e7f5b3a4c6d8e0f1a2b3c4d5e6f7a8b9c0d",
    files: [
      {
        kind: "text",
        path: "ledger.txt",
        added: 1,
        deleted: 0,
        diff: "diff --git a/ledger.txt b/ledger.txt\n--- /dev/null\n+++ b/ledger.txt\n+one line\n",
      },
    ],
  },
  fullChecks: [
    {
      check: { name: "tests", command: "npm test" },
      tier: "full",
      startedAt: CLOCK_START,
      durationMs: 1_500,
      outcome: { kind: "passed" },
      output: "1 passed\n",
      log: "ledger/2-full-tests.log",
    },
  ],
};

/**
 * What the ledger story's polisher is told: two findings, the changes its
 * lenses reviewed, and the fast checks.
 */
const polisherInput: PolisherInput = {
  story: input.story,
  findings: ROUTED,
  changes: lensInput.changes,
  fastChecks: [{ name: "types", command: "npm run typecheck" }],
};

/** The feature that the feature review's agents are told of. */
const ACCOUNTING = {
  title: "Accounting",
  description: "Keep count of every agent call's tokens and cost.",
};

/** The feature, as the feature review's prompts give it. */
const FEATURE_BLOCK =
  "<feature>\n# Accounting\n\nKeep count of every agent call's tokens and cost.\n</feature>";

/** Text that the feature review's completeness lens's prompt holds. */
const FEATURE_COMPLETENESS_TEXT =
  "You are drain's completeness lens for the feature review.";

/** The feature review's branch, which `featureReview` cuts from main. */
const FEATURE_REVIEW_BRANCH = "feature-review/accounting";

/**
 * Cuts the feature review's branch from main, opens the feature review's
 * sandbox on it, hands the sandbox to `use`, and closes it.
 */
async function featureReview<T>(
  runner: AgentRunner,
  repo: ScratchRepo,
  use: (sandbox: StorySandbox) => Promise<T>,
): Promise<T> {
  await repo.git("branch", FEATURE_REVIEW_BRANCH, "main");
  const opening = await runner.openSandbox({
    id: FEATURE_REVIEW_SANDBOX,
    branch: FEATURE_REVIEW_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    return await use(opening.sandbox);
  } finally {
    await opening.sandbox.close();
  }
}

/**
 * Runs one of the feature review's lenses once in a copy of its own, told
 * the feature, its changes and the last story's full check runs, and removes
 * the copy.
 */
async function reviewFeature(
  sandbox: StorySandbox,
  lens: Lens,
): Promise<AgentCall<LensResult>> {
  const added = await sandbox.addLensCopies([lens]);
  if (added.kind !== "added") throw new Error(JSON.stringify(added));
  try {
    return await added.copies.runLens(
      lens,
      {
        feature: ACCOUNTING,
        round: 1,
        numberFrom: 1,
        earlier: [],
        changes: lensInput.changes,
        fullChecks: lensInput.fullChecks,
      },
      SETTINGS,
    );
  } finally {
    await added.copies.remove();
  }
}

/**
 * Opens the ledger story's sandbox, runs its polisher and each of its result
 * retries, up to `calls` agent calls in all, for as long as each gives no
 * result, and closes the sandbox.
 */
async function polish(
  runner: AgentRunner,
  calls: number,
  settings: StepSettings = SETTINGS,
): Promise<readonly AgentCall<PolisherResult>[]> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const { sandbox } = opening;
    const made = [await sandbox.runPolisher(polisherInput, settings)];
    for (let left = calls - 1; left > 0; left -= 1) {
      const last = made.at(-1)?.outcome;
      if (last?.kind !== "no-result") break;
      made.push(
        await sandbox.retryPolisher(
          polisherInput.findings,
          {
            session: last.session,
            problem: last.problem,
            retriesLeft: left - 1,
          },
          settings,
        ),
      );
    }
    return made;
  } finally {
    await opening.sandbox.close();
  }
}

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

/** Opens the ledger story's sandbox, runs its implementer once, and closes it. */
async function implementOnce(
  runner: AgentRunner,
  implementerInput: ImplementerInput,
  settings: StepSettings = SETTINGS,
): Promise<AgentCallOutcome<ImplementerResult>> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    return (await opening.sandbox.runImplementer(implementerInput, settings))
      .outcome;
  } finally {
    await opening.sandbox.close();
  }
}

/**
 * Opens the ledger story's sandbox, runs its implementer, then a result
 * retry after each call until `count` calls have run, and closes the
 * sandbox. Every call but the last must end without a valid result.
 */
async function runCalls(
  runner: AgentRunner,
  count: number,
): Promise<AgentCall<ImplementerResult>[]> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const calls = [await opening.sandbox.runImplementer(input, SETTINGS)];
    for (let retry = 1; retry < count; retry += 1) {
      const { outcome } = calls.at(-1) ?? {};
      if (outcome?.kind !== "no-result")
        throw new Error(JSON.stringify(outcome));
      calls.push(
        await opening.sandbox.retryImplementer(
          {
            session: outcome.session,
            problem: outcome.problem,
            retriesLeft: count - 1 - retry,
          },
          SETTINGS,
        ),
      );
    }
    return calls;
  } finally {
    await opening.sandbox.close();
  }
}

/**
 * Opens the ledger story's sandbox, runs its implementer, which must end
 * without a valid result, retries the result once, and closes the sandbox.
 */
async function implementAndRetry(
  runner: AgentRunner,
  retriesLeft: number,
  settings: StepSettings = SETTINGS,
): Promise<{
  first: Extract<AgentCallOutcome<ImplementerResult>, { kind: "no-result" }>;
  retry: AgentCallOutcome<ImplementerResult>;
  /** The session the retry reported, if any. */
  retrySession: string | undefined;
  /** The patch of what each call left behind, if it left anything. */
  leftovers: readonly (string | undefined)[];
}> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const call = await opening.sandbox.runImplementer(input, settings);
    const first = call.outcome;
    if (first.kind !== "no-result") throw new Error(JSON.stringify(first));
    const retry = await opening.sandbox.retryImplementer(
      { session: first.session, problem: first.problem, retriesLeft },
      settings,
    );
    return {
      first,
      retry: retry.outcome,
      retrySession: retry.session,
      leftovers: [call.leftovers, retry.leftovers],
    };
  } finally {
    await opening.sandbox.close();
  }
}

/** The shape of `--settings` that holds a single `PreCompact` hook. */
const HOOKED = z.object({
  hooks: z.object({
    PreCompact: z.tuple([
      z.object({ hooks: z.tuple([z.object({ command: z.string() })]) }),
    ]),
  }),
});

/** The flags of an agent call's command line that its step's settings set. */
function stepFlags(args: readonly string[]) {
  const settings = flagValue(args, "--settings");
  const parsed: unknown =
    settings === undefined ? undefined : JSON.parse(settings);
  return {
    model: flagValue(args, "--model"),
    effort: flagValue(args, "--effort"),
    maxTurns: flagValue(args, "--max-turns"),
    maxBudgetUsd: flagValue(args, "--max-budget-usd"),
    settings: parsed,
  };
}

/**
 * A SandcastleAgentRunner on a scratch repo that has the ledger story's
 * branch, whose sandboxes run on the host with a stub `claude`.
 */
async function sandcastleRunner(
  calls: readonly ScriptedCall[],
  {
    onExec,
    committed = {},
  }: {
    readonly onExec?: (command: string) => void;
    /** Files committed on main before the story branch is cut from it. */
    readonly committed?: Readonly<Record<string, string>>;
  } = {},
): Promise<{
  runner: SandcastleAgentRunner;
  repo: ScratchRepo;
  stub: StubClaude;
  sandboxProvider: TestSandboxProvider;
  /** The drain's logs folder, in the repo as a real drain's is. */
  logs: string;
}> {
  const repo = await createScratchRepo();
  const files = Object.entries(committed);
  for (const [file, content] of files) {
    await writeFile(path.join(repo.path, file), content);
  }
  if (files.length > 0) {
    await repo.git("add", "--", ...files.map(([file]) => file));
    await repo.git("commit", "--quiet", "--message", "chore: arrange main");
  }
  await repo.git("branch", STORY_BRANCH, "main");
  const stub = await installStubClaude({ calls });
  const sandboxProvider = await createTestSandboxProvider({
    root: await tempFolder("drain-root-"),
    stubBinDir: stub.binDir,
    ...(onExec === undefined ? {} : { onExec }),
  });
  const logs = path.join(repo.path, ".sandcastle-drain", "runs", "test-drain");
  return {
    runner: new SandcastleAgentRunner({
      root: repo.path,
      sandboxProvider,
      logs,
      now: tickingClock(),
    }),
    repo,
    stub,
    sandboxProvider,
    logs,
  };
}

/** One model's tokens and cost in a `result` event's usage maps. */
function usageOf(
  inputTokens: number,
  outputTokens: number,
  cacheReadInputTokens: number,
  cacheCreationInputTokens: number,
  costUSD: number,
): ModelUsage {
  return {
    inputTokens,
    outputTokens,
    cacheReadInputTokens,
    cacheCreationInputTokens,
    costUSD,
  };
}

/** A clock that reads CLOCK_START, then moves on 250 ms each time it's read. */
function tickingClock(): () => Date {
  let next = Date.parse(CLOCK_START);
  return () => {
    const now = new Date(next);
    next += 250;
    return now;
  };
}

/**
 * A runner whose sandboxes open with a change in sandcastle's host worktree
 * of the story branch: an untracked `ledger-1.txt` unlike the implementer's,
 * so that `git am` can't apply the implementer's first commit, or that file
 * committed, which the sandbox never sees.
 */
function withHostChange(
  runner: AgentRunner,
  repo: ScratchRepo,
  change: "untracked" | "committed",
): AgentRunner {
  return {
    openSandbox: async (story) => {
      const opening = await runner.openSandbox(story);
      if (opening.kind !== "opened") return opening;
      const worktree = await worktreeOf(repo, story.branch);
      await writeFile(path.join(worktree, "ledger-1.txt"), "The host's own.\n");
      if (change === "committed") {
        await repo.git("-C", worktree, "add", "ledger-1.txt");
        await repo.git(
          "-C",
          worktree,
          "commit",
          "--quiet",
          "--message",
          "chore: change the story branch on the host",
        );
      }
      return opening;
    },
  };
}

/** The folder of the worktree that has the branch checked out. */
async function worktreeOf(repo: ScratchRepo, branch: string): Promise<string> {
  const worktrees = (await repo.git("worktree", "list", "--porcelain")).split(
    /\r?\n\r?\n/u,
  );
  const lines = worktrees
    .map((worktree) => worktree.split(/\r?\n/u))
    .find((each) => each.includes(`branch refs/heads/${branch}`));
  const folder = lines
    ?.find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length);
  if (folder === undefined) {
    throw new Error(`No worktree has ${branch} checked out.`);
  }
  return folder;
}

/** The repo's info/exclude, whose folder exists. */
async function excludeFile(repo: ScratchRepo): Promise<string> {
  const file = path.resolve(
    repo.path,
    await repo.git("rev-parse", "--git-path", "info/exclude"),
  );
  await mkdir(path.dirname(file), { recursive: true });
  return file;
}

/** A worktree's commit at `HEAD`, and its status, as git prints them. */
async function stateOf(
  repo: ScratchRepo,
  worktree: string,
): Promise<{ readonly head: string; readonly status: string }> {
  return {
    head: await repo.git("-C", worktree, "rev-parse", "HEAD"),
    status: await repo.git("-C", worktree, "status", "--porcelain"),
  };
}

/** The folder name of each worktree that git lists in this one. */
async function worktreeNames(
  repo: ScratchRepo,
  worktree: string,
): Promise<string[]> {
  return (await repo.git("-C", worktree, "worktree", "list", "--porcelain"))
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => path.posix.basename(line.slice("worktree ".length)));
}

/** Each file's bytes in base64, by its POSIX path in the folder. */
async function base64Files(
  folder: string,
  files: readonly string[],
): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file): Promise<[string, string]> => [
        file,
        (await readFile(path.join(folder, file))).toString("base64"),
      ]),
    ),
  );
}

/** The prompt of the one agent call the stub answered. */
async function onlyPrompt(stub: StubClaude): Promise<string> {
  const invocations = await stub.invocations();
  expect(invocations).toHaveLength(1);
  return invocations[0]?.prompt ?? "";
}

/** Whether a sandbox command runs `claude`, on any of its lines. */
function runsClaude(command: string): boolean {
  return /(?:^|\n)\(?claude /.test(command);
}

/** Whether a sandbox command starts with drain's agent-call marker line. */
function isAgentCall(command: string): boolean {
  return command.startsWith(`${AGENT_CALL_MARKER}\n`);
}

/** A lens's reply that ends with this result. */
function taggedLens(json: unknown): string {
  return `Reviewed the story.\n\n<lens-result>\n${JSON.stringify(json)}\n</lens-result>`;
}

/**
 * Opens the ledger story's sandbox, adds a copy for its security lens, runs
 * the lens and each of its result retries, up to `calls` agent calls in all,
 * for as long as each gives no result, each told `told`, then removes the
 * copy and closes the sandbox.
 */
async function review(
  runner: AgentRunner,
  calls: number,
  told: LensInput = lensInput,
): Promise<readonly AgentCall<LensResult>[]> {
  return withLensCopies(runner, ["security"], async (copies) => {
    const made = [await copies.runLens("security", told, SETTINGS)];
    for (let left = calls - 1; left > 0; left -= 1) {
      const last = made.at(-1)?.outcome;
      if (last?.kind !== "no-result") break;
      made.push(
        await copies.retryLens(
          "security",
          told,
          {
            session: last.session,
            problem: last.problem,
            retriesLeft: left - 1,
          },
          SETTINGS,
        ),
      );
    }
    return made;
  });
}

/**
 * Opens the ledger story's sandbox, adds a copy for each lens, and hands the
 * copies to `use`, then removes them and closes the sandbox.
 */
async function withLensCopies<T>(
  runner: AgentRunner,
  lenses: readonly Lens[],
  use: (copies: LensCopies) => Promise<T>,
): Promise<T> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const added = await opening.sandbox.addLensCopies(lenses);
    if (added.kind !== "added") throw new Error(JSON.stringify(added));
    try {
      return await use(added.copies);
    } finally {
      await added.copies.remove();
    }
  } finally {
    await opening.sandbox.close();
  }
}

/** The polisher's reply that ends with this result. */
function taggedPolisher(json: unknown): string {
  return `Polished the story.\n\n<polisher-result>\n${JSON.stringify(json)}\n</polisher-result>`;
}

/** An implementer's reply that ends with this result. */
function tagged(json: unknown): string {
  return `All done.\n\n<implementer-result>\n${JSON.stringify(json)}\n</implementer-result>`;
}
