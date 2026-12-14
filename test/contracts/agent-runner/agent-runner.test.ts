// The AgentRunner contract's suite (.claude/rules/testing.md): every agent
// runner turns the same implementer's reply into the same outcome.
import { describe, expect, test } from "vitest";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { ImplementerInput } from "../../../src/application/contracts/agent-runner/types/implementer-input.ts";
import type { AgentCallOutcome } from "../../../src/domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../src/domain/implementer-result/implementer-result.ts";

/** An implementer's agent call, as a test arranges it. */
type Scenario = {
  readonly name: string;
  /** What the implementer does, for a runner that runs one. */
  readonly implementer: {
    /** The text its reply ends with. */
    readonly reply: string;
    /** How many commits it makes. */
    readonly commits: number;
    readonly exitCode?: number;
    /** Whether its `result` event reports an error. */
    readonly isError?: boolean;
  };
  /** What a runner that runs no implementer gives in its place. */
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
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeAgentRunner",
    arrange: async ({ outcome }) =>
      new FakeAgentRunner({ ledger: { kind: "opens", implementer: outcome } }),
  },
];

const STORY_BRANCH = "story/accounting/ledger";

const input: ImplementerInput = {
  feature: {
    title: "Accounting",
    description: "drain keeps count of the time and tokens a drain uses.",
  },
  story: {
    id: "ledger",
    number: 1,
    title: "Record every agent call in the ledger",
    status: "ready",
    dependencies: [],
    text: "Every agent call's time and tokens go in the ledger.\n\n## Acceptance criteria\n\n- Each agent call appends one line to the ledger.",
    acceptanceCriteria: ["Each agent call appends one line to the ledger."],
    source: "docs/features/accounting/01-ledger.md",
  },
  drainedStories: [],
};

// Runners word the details of a failure in their own way.
const anyText: unknown = expect.any(String);
const textContaining = (text: string): unknown => expect.stringContaining(text);

const criterion = {
  criterion: "Each agent call appends one line to the ledger.",
  met: true,
  evidence: "ledger.test.ts passes.",
};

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
    outcome: { kind: "no-result", problem: { kind: "missing" } },
  },
  {
    name: "gives a result that isn't JSON",
    implementer: {
      reply: '<implementer-result>{"outcome": "done",}</implementer-result>',
      commits: 1,
    },
    outcome: {
      kind: "no-result",
      problem: { kind: "invalid-json", detail: "Expected a property name." },
    },
    expected: {
      kind: "no-result",
      problem: { kind: "invalid-json", detail: anyText },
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
      problem: { kind: "fails-schema", detail: "criteria is empty." },
    },
    expected: {
      kind: "no-result",
      problem: { kind: "fails-schema", detail: anyText },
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
];

describe.each(implementations)("$name", ({ arrange }) => {
  test.each(scenarios)(
    "an implementer that $name",
    async (scenario) => {
      const runner = await arrange(scenario);

      const opening = await runner.openSandbox({
        id: "ledger",
        branch: STORY_BRANCH,
      });
      if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
      const call = await opening.sandbox.runImplementer(input);
      await opening.sandbox.close();

      expect(call).toEqual(scenario.expected ?? scenario.outcome);
    },
    60_000,
  );
});

/** An implementer's reply that ends with this result. */
function tagged(json: unknown): string {
  return `All done.\n\n<implementer-result>\n${JSON.stringify(json)}\n</implementer-result>`;
}
