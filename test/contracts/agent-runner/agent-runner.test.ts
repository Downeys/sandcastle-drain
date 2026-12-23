// The AgentRunner contract's suite (.claude/rules/testing.md): what every
// agent runner does around each agent call, whichever agent it runs.
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { claudeCode, createSandbox } from "@ai-hero/sandcastle";
import { describe, expect, onTestFinished, test } from "vitest";
import * as z from "zod";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentCall } from "../../../src/domain/agents/agent-call/agent-call.ts";
import type { ImplementerResult } from "../../../src/domain/agents/implementer-result/implementer-result.ts";
import { COMPACT_INSTRUCTIONS } from "../../../src/infrastructure/sandcastle-agent-runner/constants/compact-instructions.ts";
import { PRE_COMPACT_HOOK } from "../../../src/infrastructure/sandcastle-agent-runner/constants/pre-compact-hook.ts";
import { SandcastleAgentRunner } from "../../../src/infrastructure/sandcastle-agent-runner/sandcastle-agent-runner.ts";
import { asAgentCall } from "../../../src/infrastructure/sandcastle-agent-runner/utils/as-agent-call.ts";
import { installStubClaude } from "../../stub-claude/stub-claude.ts";
import type { ModelUsage } from "../../stub-claude/types/model-usage.ts";
import type { ScriptedCall } from "../../stub-claude/types/scripted-call.ts";
import { createTestSandboxProvider } from "../../test-sandbox-provider/test-sandbox-provider.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { flagValue } from "../../utils/flag-value.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";
import { tempFolder } from "../../utils/temp-folder.ts";
import { anyText } from "./constants/any-text.ts";
import { CLOCK_START } from "./constants/clock-start.ts";
import { criterion } from "./constants/criterion.ts";
import { done } from "./constants/done.ts";
import { FIVE_HOUR_LIMIT } from "./constants/five-hour-limit.ts";
import { implementerInput } from "./constants/implementer-input.ts";
import { LEDGER_COMMIT } from "./constants/ledger-commit.ts";
import { LEDGER_SESSION } from "./constants/ledger-session.ts";
import { LEDGER_STORY } from "./constants/ledger-story.ts";
import { LIMIT_HIT } from "./constants/limit-hit.ts";
import { RETRY_TEXT } from "./constants/retry-text.ts";
import { SANDBOX_TIMEOUT } from "./constants/sandbox-timeout.ts";
import { SETTINGS } from "./constants/settings.ts";
import { STEP_1 } from "./constants/step-1.ts";
import { STORY_BRANCH } from "./constants/story-branch.ts";
import { TURN_LIMIT } from "./constants/turn-limit.ts";
import { base64Files } from "./utils/base64-files.ts";
import { implementAndRetry } from "./utils/implement-and-retry.ts";
import { implementOnce } from "./utils/implement-once.ts";
import { isAgentCall } from "./utils/is-agent-call.ts";
import { sandcastleRunner } from "./utils/sandcastle-runner.ts";
import { stepFlags } from "./utils/step-flags.ts";
import { tagged } from "./utils/tagged.ts";
import { textContaining } from "./utils/text-containing.ts";
import { tickingClock } from "./utils/ticking-clock.ts";
import { withHostChange } from "./utils/with-host-change.ts";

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

type Implementation = {
  readonly name: string;
  /** An agent runner on which the ledger story's agent calls do what the scenario says. */
  readonly arrangeFigures: (scenario: FiguresScenario) => Promise<AgentRunner>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeAgentRunner",
    arrangeFigures: async ({ calls: [implementer, ...retries] }) => {
      if (implementer === undefined) throw new Error("No call to arrange.");
      return new FakeAgentRunner({
        ledger: { kind: "opens", implementer, retries },
      });
    },
  },
  {
    name: "SandcastleAgentRunner",
    arrangeFigures: async ({ script }) =>
      (await sandcastleRunner(script)).runner,
  },
];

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
    name: "an implementer that hits the subscription limit, whose result event has no terminal reason",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        ...LIMIT_HIT,
        result: {
          ...LIMIT_HIT.result,
          num_turns: 4,
          model_usage_since_last_result: {
            "claude-stub-5": usageOf(300, 40, 9_000, 1_000, 0.125),
          },
        },
      },
    ],
    calls: [
      {
        outcome: {
          kind: "rate-limited",
          limit: FIVE_HOUR_LIMIT,
          commits: 0,
          session: LEDGER_SESSION,
        },
        startedAt: CLOCK_START,
        durationMs: 250,
        tokens: { input: 300, output: 40, cacheRead: 9_000, cacheWrite: 1_000 },
        costUsd: 0.125,
        turns: 4,
        compactions: 0,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
    ],
  },
  {
    // A real limit hit's result event has an empty modelUsage, and the
    // session goes on in its limit retry.
    name: "a result retry after a call whose result event gave an empty running total for the session",
    script: [
      {
        promptContains: LEDGER_STORY,
        sessionId: LEDGER_SESSION,
        stream: [{ text: "I'm done." }],
        result: {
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
        stream: [{ text: "Still no block." }],
        result: { modelUsage: {} },
        resultWithout: ["model_usage_since_last_result"],
      },
      {
        promptContains: RETRY_TEXT,
        matchesBefore: 1,
        stream: [{ text: tagged(done) }],
        result: {
          modelUsage: {
            "claude-stub-5": usageOf(2_100, 6_400, 180_000, 20_500, 0.875),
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
        turns: 1,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/1-implementer.transcript.jsonl",
        session: LEDGER_SESSION,
      },
      {
        outcome: {
          kind: "no-result",
          problem: { kind: "missing" },
          commits: 0,
          session: LEDGER_SESSION,
        },
        startedAt: "2026-12-14T10:32:07.500Z",
        durationMs: 250,
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        costUsd: 0,
        turns: 1,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/2-implementer.transcript.jsonl",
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
        startedAt: "2026-12-14T10:32:08.000Z",
        durationMs: 250,
        tokens: { input: 100, output: 400, cacheRead: 30_000, cacheWrite: 500 },
        costUsd: 0.125,
        turns: 1,
        terminalReason: "completed",
        compactions: 0,
        transcript: "ledger/3-implementer.transcript.jsonl",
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

describe.each(implementations)("$name", ({ arrangeFigures }) => {
  test.each(figuresScenarios)(
    "what $name took",
    async (scenario) => {
      const runner = await arrangeFigures(scenario);

      const calls = await runCalls(runner, scenario.calls.length);

      expect(calls.at(-1)).toEqual(scenario.expected ?? scenario.calls.at(-1));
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
        await opening.sandbox.runImplementer(implementerInput, SETTINGS);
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
        await opening.sandbox.runImplementer(implementerInput, SETTINGS);
        ({ outcome: second } = await opening.sandbox.runImplementer(
          implementerInput,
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
          implementerInput,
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

describe("SandcastleAgentRunner, after a limit hit", () => {
  test(
    "the call's commits reach the story branch on the host before the sandbox closes, and count as its own",
    async () => {
      const { runner, repo } = await sandcastleRunner([
        {
          promptContains: LEDGER_STORY,
          sessionId: LEDGER_SESSION,
          commits: [LEDGER_COMMIT],
          ...LIMIT_HIT,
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
          implementerInput,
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
        call: {
          kind: "rate-limited",
          limit: FIVE_HOUR_LIMIT,
          commits: 1,
          session: LEDGER_SESSION,
        },
        storyBranchChanges: "ledger.txt",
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
          implementerInput,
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
        implementerInput,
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
        implementerInput,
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
        implementerInput,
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

      await implementOnce(runner, implementerInput);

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

      await implementOnce(runner, implementerInput, {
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
      await implementOnce(runner, implementerInput);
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
    const calls = [
      await opening.sandbox.runImplementer(implementerInput, SETTINGS),
    ];
    for (let retry = 1; retry < count; retry += 1) {
      const { outcome } = calls.at(-1) ?? {};
      if (outcome?.kind !== "no-result")
        throw new Error(JSON.stringify(outcome));
      calls.push(
        await opening.sandbox.retryImplementer(
          {
            kind: "result-retry",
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

/** The shape of `--settings` that holds a single `PreCompact` hook. */
const HOOKED = z.object({
  hooks: z.object({
    PreCompact: z.tuple([
      z.object({ hooks: z.tuple([z.object({ command: z.string() })]) }),
    ]),
  }),
});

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

/** The repo's info/exclude, whose folder exists. */
async function excludeFile(repo: ScratchRepo): Promise<string> {
  const file = path.resolve(
    repo.path,
    await repo.git("rev-parse", "--git-path", "info/exclude"),
  );
  await mkdir(path.dirname(file), { recursive: true });
  return file;
}
