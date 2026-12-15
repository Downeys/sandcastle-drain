// The StoryRunRepository contract's suite (.claude/rules/testing.md): every
// story run repository gives back each story's latest story run as it was
// last saved.
import { describe, expect, test } from "vitest";
import { FakeStoryRunRepository } from "../../../src/application/contracts/story-run-repository/fakes/fake-story-run-repository.ts";
import type { StoryRunRepository } from "../../../src/application/contracts/story-run-repository/story-run-repository.ts";
import type { AgentCallOutcome } from "../../../src/domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../src/domain/implementer-result/implementer-result.ts";
import type { StoryRun } from "../../../src/domain/story-run/story-run.ts";
import type { CompletedStep } from "../../../src/domain/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../../src/domain/story-run-outcome/story-run-outcome.ts";

const STORY_BRANCH = "story/accounting/ledger";

/** The ledger story's story run, as the use case starts it. */
const LEDGER = {
  feature: "accounting",
  story: "ledger",
  storyBranch: STORY_BRANCH,
} as const;

const NEEDS_HUMAN: StoryRunOutcome = {
  kind: "needs-human",
  reason: "the implementer asks: Which file should the ledger go in?",
};

const CRITERION = "Each agent call appends one line to the ledger.";

/** The implementer's result for a story that's done. */
const DONE: AgentCallOutcome<ImplementerResult> = {
  kind: "returned",
  result: {
    outcome: { kind: "done" },
    criteria: [
      { criterion: CRITERION, met: true, evidence: "ledger.test.ts passes." },
    ],
    summary: "Each agent call appends a line to ledger.txt.",
    subject: "feat(ledger): record every agent call",
  },
  commits: 2,
};

const DRAINED: StoryRunOutcome = {
  kind: "drained",
  summary: "Each agent call appends a line to ledger.txt.",
  subject: "feat(ledger): record every agent call",
};

/** The session the ledger story's implementer reports. */
const SESSION = "5e55a0b1-1ed9-4c4e-8f00-000000000001";

/**
 * The text between an implementer's result tags, as an agent on Windows
 * might write it: CRLF line ends, quotes and text that isn't ASCII.
 */
const BLOCK =
  '{"outcome": "done",\r\n "summary": "Die Zählung \\"läuft\\" – fertig."}\r\n';

/** The implementer's step, done with this outcome, in the ledger story's session. */
function implemented(
  outcome: AgentCallOutcome<ImplementerResult>,
): CompletedStep {
  return { step: "implementer", outcome, session: SESSION };
}

/** A story run whose steps and outcome are these, in every shape they can take. */
const roundTrips: readonly {
  readonly name: string;
  readonly steps: readonly CompletedStep[];
  readonly outcome?: StoryRunOutcome;
}[] = [
  {
    name: "implementer is done with a subject, and drained with it",
    steps: [implemented(DONE)],
    outcome: DRAINED,
  },
  {
    name: "implementer is done without a subject, and drained without one",
    steps: [
      implemented({
        kind: "returned",
        result: {
          outcome: { kind: "done" },
          criteria: [
            {
              criterion: CRITERION,
              met: true,
              evidence: "ledger.test.ts passes.",
            },
          ],
          summary: "Each agent call appends a line to ledger.txt.",
        },
        commits: 1,
      }),
    ],
    outcome: {
      kind: "drained",
      summary: "Each agent call appends a line to ledger.txt.",
    },
  },
  {
    name: "implementer asks a question, and needs a human",
    steps: [
      implemented({
        kind: "returned",
        result: {
          outcome: {
            kind: "needs-human",
            question: "Which file should the ledger go in?",
          },
          criteria: [
            { criterion: CRITERION, met: false, evidence: "Not started." },
          ],
          summary: "Stopped before writing the ledger.",
          subject: "feat(ledger): record every agent call",
        },
        commits: 0,
      }),
    ],
    outcome: NEEDS_HUMAN,
  },
  {
    name: "implementer proposes a split",
    steps: [
      implemented({
        kind: "returned",
        result: {
          outcome: {
            kind: "split-proposed",
            stories: [
              {
                title: "Record agent calls",
                acceptanceCriteria: ["A line each.", "In order."],
              },
              { title: "Record check runs", acceptanceCriteria: [] },
            ],
          },
          criteria: [],
          summary: "The story holds two.",
        },
        commits: 0,
      }),
    ],
  },
  {
    name: "implementer failed",
    steps: [
      implemented({
        kind: "failed",
        reason: "claude-code exited with code 1: Interrupted.",
      }),
    ],
  },
  {
    name: "implementer ended early, with the result event's text",
    steps: [
      implemented({
        kind: "ended-early",
        terminalReason: "rapid_refill_breaker",
        detail: "Autocompact is thrashing.",
      }),
    ],
  },
  {
    name: "implementer ended early, with no text",
    steps: [implemented({ kind: "ended-early", terminalReason: "max_turns" })],
  },
  {
    name: "implementer gave no result",
    steps: [
      implemented({
        kind: "no-result",
        problem: { kind: "missing" },
        commits: 1,
        session: SESSION,
      }),
    ],
  },
  {
    name: "implementer gave a result that isn't JSON",
    steps: [
      implemented({
        kind: "no-result",
        problem: {
          kind: "invalid-json",
          detail: "Expected double-quoted property name in JSON at position 19",
          block: BLOCK,
        },
        commits: 1,
        session: SESSION,
      }),
    ],
  },
  {
    name: "implementer gave a result that fails its schema",
    steps: [
      implemented({
        kind: "no-result",
        problem: {
          kind: "fails-schema",
          detail:
            "✖ Too small: expected array to have >=1 items\n  → at criteria",
          block: BLOCK,
        },
        commits: 0,
        session: SESSION,
      }),
    ],
  },
  {
    name: "implementer left the host out of step",
    steps: [
      implemented({
        kind: "out-of-step",
        reason: "the story branch is gone from the host",
      }),
    ],
  },
  {
    name: "implementer's agent call reported no session",
    steps: [
      {
        step: "implementer",
        outcome: { kind: "failed", reason: "claude-code exited with code 1:" },
      },
    ],
  },
];

type Implementation = {
  readonly name: string;
  /** A new story run repository that holds no story run. */
  readonly arrange: () => Promise<StoryRunRepository>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeStoryRunRepository",
    arrange: async () => new FakeStoryRunRepository(),
  },
];

describe.each(implementations)("$name", ({ arrange }) => {
  test("reads a story with no story run as none", async () => {
    const storyRuns = await arrange();

    expect(await storyRuns.latest("accounting", "ledger")).toEqual({
      kind: "none",
    });
  });

  test("starts a story's first story run as number 1 on its story branch, with no steps and no outcome, and reads it back", async () => {
    const storyRuns = await arrange();

    const started = await storyRuns.start(LEDGER);

    const expected: StoryRun = {
      feature: "accounting",
      story: "ledger",
      number: 1,
      storyBranch: STORY_BRANCH,
      steps: [],
    };
    expect(started).toStrictEqual(expected);
    expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
      kind: "found",
      storyRun: expected,
    });
  });

  test("numbers each story's story runs on from its last, apart from every other story's, in any feature", async () => {
    const storyRuns = await arrange();
    const start = async (feature: string, story: string) =>
      (
        await storyRuns.start({
          feature,
          story,
          storyBranch: `story/${feature}/${story}`,
        })
      ).number;

    const numbers = [
      await start("accounting", "ledger"),
      await start("accounting", "ledger"),
      await start("accounting", "report"),
      await start("billing", "ledger"),
      await start("accounting", "ledger"),
    ];

    expect(numbers).toEqual([1, 2, 1, 1, 3]);
  });

  test("replaces a story run's last save with its next", async () => {
    const storyRuns = await arrange();
    const started = await storyRuns.start(LEDGER);
    await storyRuns.save({ ...started, steps: [implemented(DONE)] });

    await storyRuns.save({
      ...started,
      steps: [implemented(DONE)],
      outcome: DRAINED,
    });

    expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
      kind: "found",
      storyRun: {
        ...started,
        steps: [implemented(DONE)],
        outcome: DRAINED,
      },
    });
  });

  test.each(roundTrips)(
    "reads back a story run whose $name, as it was saved",
    async ({ steps, outcome }) => {
      const storyRuns = await arrange();
      const started = await storyRuns.start(LEDGER);
      const storyRun: StoryRun = {
        ...started,
        steps,
        ...(outcome === undefined ? {} : { outcome }),
      };

      await storyRuns.save(storyRun);

      expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
        kind: "found",
        storyRun,
      });
    },
  );

  test("reads a story's highest-numbered story run, whichever was saved last", async () => {
    const storyRuns = await arrange();
    const first = await storyRuns.start(LEDGER);
    const second = await storyRuns.start(LEDGER);

    await storyRuns.save({ ...first, outcome: NEEDS_HUMAN });

    expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
      kind: "found",
      storyRun: second,
    });
  });
});
