// The AgentRunner contract's suite (.claude/rules/testing.md), for the
// polisher.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentCall } from "../../../src/domain/agents/agent-call/agent-call.ts";
import type { PolisherResult } from "../../../src/domain/agents/polisher-result/polisher-result.ts";
import type { StepSettings } from "../../../src/domain/agents/step-settings/step-settings.ts";
import { PRE_COMPACT_HOOK } from "../../../src/infrastructure/sandcastle-agent-runner/constants/pre-compact-hook.ts";
import type { ResultFields } from "../../stub-claude/types/result-fields.ts";
import type { StreamStep } from "../../stub-claude/types/stream-step.ts";
import { flagValue } from "../../utils/flag-value.ts";
import { anyText } from "./constants/any-text.ts";
import { COVERING } from "./constants/covering.ts";
import { DECLINED_NAMING } from "./constants/declined-naming.ts";
import { FIVE_HOUR_LIMIT } from "./constants/five-hour-limit.ts";
import { FIXED_INJECTION } from "./constants/fixed-injection.ts";
import { LEDGER_STORY } from "./constants/ledger-story.ts";
import { LIMIT_HIT } from "./constants/limit-hit.ts";
import { LIMIT_RETRY_TEXT } from "./constants/limit-retry-text.ts";
import { lensInput } from "./constants/lens-input.ts";
import { polisherInput } from "./constants/polisher-input.ts";
import { POLISHER_TEXT } from "./constants/polisher-text.ts";
import { RETRY_TEXT } from "./constants/retry-text.ts";
import { SANDBOX_TIMEOUT } from "./constants/sandbox-timeout.ts";
import { SESSION_LIMIT } from "./constants/session-limit.ts";
import { SETTINGS } from "./constants/settings.ts";
import { STORY_BRANCH } from "./constants/story-branch.ts";
import { SUBJECT } from "./constants/subject.ts";
import { onlyPrompt } from "./utils/only-prompt.ts";
import { sandcastleRunner } from "./utils/sandcastle-runner.ts";
import { stepFlags } from "./utils/step-flags.ts";
import { taggedPolisher } from "./utils/tagged-polisher.ts";
import { textContaining } from "./utils/text-containing.ts";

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
    /** Its stream's events, in place of the reply alone. */
    readonly stream?: readonly StreamStep[];
    /** How many commits it makes. Defaults to none. */
    readonly commits?: number;
    /** Its `result` event's fields, over the stub's defaults. */
    readonly result?: ResultFields;
    /** The fields its `result` event leaves out. */
    readonly resultWithout?: readonly (keyof ResultFields)[];
  }[];
  /** What a runner that runs no polisher gives for each call. */
  readonly outcomes: readonly AgentCallOutcome<PolisherResult>[];
  /** The last call's outcome every runner gives, where it may differ in its details. */
  readonly expected?: unknown;
};

type Implementation = {
  readonly name: string;
  /** An agent runner on which the ledger story's polisher does what the scenario says. */
  readonly arrangePolisher: (
    scenario: PolisherScenario,
  ) => Promise<AgentRunner>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeAgentRunner",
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
    arrangePolisher: async ({ replies }) =>
      (
        await sandcastleRunner(
          replies.map(
            ({ reply, stream, commits = 0, result, resultWithout }, index) => ({
              ...(index === 0
                ? {
                    promptContains: POLISHER_TEXT,
                    sessionId: POLISHER_SESSION,
                  }
                : { promptContains: RETRY_TEXT, matchesBefore: index - 1 }),
              commits: Array.from({ length: commits }, (_, commit) => ({
                message: `fix(ledger): polish ${commit + 1}`,
                files: {
                  [`polished-${commit + 1}.txt`]: `polish ${commit + 1}\n`,
                },
              })),
              stream: stream ?? [{ text: reply }],
              ...(result === undefined ? {} : { result }),
              ...(resultWithout === undefined ? {} : { resultWithout }),
            }),
          ),
        )
      ).runner,
  },
];

/** The session the ledger story's polisher reports. */
const POLISHER_SESSION = "9015e55a-1ed9-4c4e-8f00-000000000005";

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
    name: "commits, then hits the subscription limit",
    replies: [{ reply: SESSION_LIMIT, ...LIMIT_HIT, commits: 1 }],
    outcomes: [
      {
        kind: "rate-limited",
        limit: FIVE_HOUR_LIMIT,
        commits: 1,
        session: POLISHER_SESSION,
      },
    ],
  },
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

describe.each(implementations)("$name", ({ arrangePolisher }) => {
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
    "a limit retry of the polisher's resumes its session, says what it left uncommitted was discarded, and reads a result that must still answer each routed finding",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: POLISHER_TEXT,
          sessionId: POLISHER_SESSION,
          ...LIMIT_HIT,
        },
        {
          promptContains: LIMIT_RETRY_TEXT,
          stream: [
            { text: taggedPolisher({ dispositions: [FIXED_INJECTION] }) },
          ],
        },
      ]);

      const [, retry] = await polish(runner, 2);

      const [, invocation] = await stub.invocations();
      expect(retry?.outcome).toEqual({
        kind: "no-result",
        problem: {
          kind: "fails-schema",
          detail: textContaining("✖ no disposition for conventions-1"),
          block: anyText,
        },
        commits: 0,
        session: POLISHER_SESSION,
      });
      expect(flagValue(invocation?.args ?? [], "--resume")).toBe(
        POLISHER_SESSION,
      );
      for (const text of [
        "The subscription limit has reset, so you can go on.",
        "anything you left uncommitted was discarded",
        "end your reply with your <polisher-result> block",
      ]) {
        expect(invocation?.prompt).toContain(text);
      }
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

/**
 * Opens the ledger story's sandbox, runs its polisher and each of its
 * retries, up to `calls` agent calls in all, and closes the sandbox. A call
 * that gives no result gets a result retry, and one that hits the
 * subscription limit with a session a limit retry.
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
      const retry =
        last?.kind === "no-result"
          ? ({
              kind: "result-retry",
              session: last.session,
              problem: last.problem,
              retriesLeft: left - 1,
            } as const)
          : last?.kind === "rate-limited" && last.session !== undefined
            ? ({ kind: "limit-retry", session: last.session } as const)
            : undefined;
      if (retry === undefined) break;
      made.push(
        await sandbox.retryPolisher(polisherInput.findings, retry, settings),
      );
    }
    return made;
  } finally {
    await opening.sandbox.close();
  }
}
