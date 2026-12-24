// The StoryRunRepository contract's suite (.claude/rules/testing.md): every
// story run repository gives back each story's latest story run as it was
// last saved.
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { FakeStoryRunRepository } from "../../../src/application/contracts/story-run-repository/fakes/fake-story-run-repository.ts";
import type { StoryRunRepository } from "../../../src/application/contracts/story-run-repository/story-run-repository.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { Finding } from "../../../src/domain/review/finding/finding.ts";
import type { ImplementerResult } from "../../../src/domain/agents/implementer-result/implementer-result.ts";
import type { LensResult } from "../../../src/domain/agents/lens-result/lens-result.ts";
import type { StoryRun } from "../../../src/domain/drains/story-run/story-run.ts";
import type { CompletedStep } from "../../../src/domain/drains/story-run/types/completed-step.ts";
import type { StoryRunOutcome } from "../../../src/domain/drains/story-run-outcome/story-run-outcome.ts";
import type { TriagedFindings } from "../../../src/domain/review/triage/types/triaged-findings.ts";
import { JsonStoryRunRepository } from "../../../src/infrastructure/json-story-run-repository/json-story-run-repository.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";

// The file system, at the edge: each function does what the real one does,
// unless a test makes it fail.
vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    writeFile: vi.fn<typeof real.writeFile>(real.writeFile),
    rename: vi.fn<typeof real.rename>(real.rename),
  };
});

afterEach(() => {
  vi.mocked(writeFile).mockReset();
  vi.mocked(rename).mockReset();
});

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

/** The session the ledger story's fixer reports. */
const FIXER_SESSION = "f12e5e55-1ed9-4c4e-8f00-000000000003";

/** The full checks' round after the implementer: the tests fail. */
const TESTS_FAIL: CompletedStep = {
  step: "full-checks",
  round: 0,
  checks: [
    { check: "types", outcome: { kind: "passed" } },
    { check: "tests", outcome: { kind: "failed", exitCode: 1 } },
  ],
  fingerprint: [
    {
      check: "tests",
      exitCode: 1,
      failures: [
        "AssertionError: expected '' to be 'one line'",
        "FAIL src/ledger.test.ts > appends a line",
      ],
    },
  ],
};

/** The tip of the ledger story's branch on the host when its lenses reviewed it. */
const HEAD = "3f1c9a7e5b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a";

/** The commit the ledger story's lens copies started from. */
const SANDBOX_HEAD = "9d2b4f6a8c0e1b3d5f7a9c2e4b6d8f0a3f1c9a7e";

/** The session a lens reports. */
const LENS_SESSION = "1e45e55a-1ed9-4c4e-8f00-000000000004";

/** A security finding with all a finding can have, for the polisher. */
const INJECTION: Finding = {
  id: "security-1",
  lens: "security",
  category: "security",
  summary: "The ledger's path comes from the story's id unchecked.",
  file: "src/ledger.ts",
  lines: "12-18",
  evidence: { source: "code", quote: "path.join(root, story.id)" },
  suggestedFix: "Check the id against the story id pattern.",
};

/** A design finding on a file the story didn't change, which is deferred. */
const OUTSIDE: Finding = {
  id: "completeness-1",
  lens: "completeness",
  category: "design",
  summary: "The README still calls the ledger planned.",
  file: "README.md",
  evidence: { source: "acceptance criterion", quote: CRITERION },
  suggestedFix: "",
};

/** A convention finding with no file, lines or evidence, which is dropped. */
const UNPROVEN: Finding = {
  id: "conventions-1",
  lens: "conventions",
  category: "convention",
  summary: "The ledger's names don't follow the repo's style.",
  suggestedFix: "",
};

/** A suggestion, which is dropped. */
const SUGGESTION: Finding = {
  id: "conventions-2",
  lens: "conventions",
  category: "suggestion",
  summary: "The ledger could batch its writes.",
  evidence: { source: "check output", quote: "1 passed in 2.1 s" },
  suggestedFix: "Write the lines in one call.",
};

/** A convention finding with a file but no lines, for the polisher. */
const NAMING: Finding = {
  id: "conventions-3",
  lens: "conventions",
  category: "convention",
  summary: "The ledger's writer isn't named for the glossary's term.",
  file: "src/ledger.ts",
  evidence: { source: "code", quote: "export class Appender" },
  suggestedFix: "Rename it LedgerWriter.",
};

/** The session the ledger story's polisher reports. */
const POLISHER_SESSION = "9015e55a-1ed9-4c4e-8f00-000000000005";

/** Why the polisher declined NAMING. */
const DECLINED_BECAUSE =
  "Renaming the writer would change files outside the story.";

/**
 * The polisher's step that fixed INJECTION and declined NAMING, with this
 * many commits.
 */
function polished(commits: number): CompletedStep {
  return {
    step: "polisher",
    round: 1,
    session: POLISHER_SESSION,
    outcome: {
      kind: "returned",
      result: {
        dispositions: [
          {
            findingId: "security-1",
            outcome: "fixed",
            reason: "The id is checked against the story id pattern.",
          },
          {
            findingId: "conventions-3",
            outcome: "declined",
            reason: DECLINED_BECAUSE,
          },
        ],
      },
      commits,
    },
    declined: [{ finding: NAMING, reason: DECLINED_BECAUSE }],
  };
}

/** A lens's call that returned these findings. */
function returned(
  findings: readonly Finding[],
  earlier: LensResult["earlier"] = [],
): AgentCallOutcome<LensResult> {
  return { kind: "returned", result: { findings, earlier }, commits: 0 };
}

/** The first review round, its lenses ended so, its findings routed so. */
function reviewRound(
  lenses: Extract<CompletedStep, { step: "review-round" }>["lenses"],
  triage: TriagedFindings = { polisher: [], deferred: [], dropped: [] },
): CompletedStep {
  return {
    step: "review-round",
    round: 1,
    head: HEAD,
    sandboxHead: SANDBOX_HEAD,
    lenses,
    ...triage,
    reopened: [],
  };
}

/** The fixer's step in round k, with this outcome, in its session. */
function fixed(round: number, outcome: AgentCallOutcome<null>): CompletedStep {
  return { step: "fixer", round, outcome, session: FIXER_SESSION };
}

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
        reason: "the sandbox's branch is gone from the host",
      }),
    ],
  },
  {
    name: "fixer made the full checks pass in its first round, and it drained",
    steps: [
      implemented(DONE),
      TESTS_FAIL,
      fixed(1, { kind: "returned", result: null, commits: 1 }),
      {
        step: "full-checks",
        round: 1,
        checks: [
          { check: "types", outcome: { kind: "passed" } },
          { check: "tests", outcome: { kind: "passed" } },
        ],
      },
    ],
    outcome: DRAINED,
  },
  {
    name: "full checks failed two ways, then the same two ways, and it needs a human",
    steps: [
      implemented(DONE),
      ...[0, 1].flatMap((round): CompletedStep[] => [
        {
          step: "full-checks",
          round,
          checks: [
            { check: "types", outcome: { kind: "failed", exitCode: 2 } },
            { check: "tests", outcome: { kind: "failed", exitCode: 1 } },
          ],
          fingerprint: [
            {
              check: "types",
              exitCode: 2,
              failures: ["src/ledger.ts(3,1): error TS2304"],
            },
            { check: "tests", exitCode: 1, failures: [] },
          ],
        },
      ]),
    ],
    outcome: {
      kind: "needs-human",
      reason:
        "the fixer's run 1 left the full checks failing the same way: types and tests",
    },
  },
  {
    name: "fixer committed nothing",
    steps: [
      implemented(DONE),
      TESTS_FAIL,
      fixed(1, { kind: "returned", result: null, commits: 0 }),
    ],
  },
  {
    name: "fixer failed, and reported no session",
    steps: [
      implemented(DONE),
      TESTS_FAIL,
      {
        step: "fixer",
        round: 1,
        outcome: { kind: "failed", reason: "claude-code exited with code 1:" },
      },
    ],
  },
  {
    name: "fixer ended early in a later round, with the result event's text",
    steps: [
      implemented(DONE),
      TESTS_FAIL,
      fixed(3, {
        kind: "ended-early",
        terminalReason: "max_turns",
        detail: "Reached the turn limit.",
      }),
    ],
  },
  {
    name: "fixer left the host out of step",
    steps: [
      implemented(DONE),
      TESTS_FAIL,
      fixed(1, {
        kind: "out-of-step",
        reason: "the sandbox's branch is gone from the host",
      }),
    ],
  },
  {
    name: "lenses found what triage routed to the polisher, deferred and dropped",
    steps: [
      implemented(DONE),
      reviewRound(
        [
          {
            lens: "completeness",
            outcome: returned([OUTSIDE]),
            session: LENS_SESSION,
          },
          {
            lens: "conventions",
            outcome: returned(
              [UNPROVEN, SUGGESTION],
              [{ id: "conventions-1", resolved: false }],
            ),
            session: LENS_SESSION,
          },
          {
            lens: "security",
            outcome: returned([INJECTION]),
            session: LENS_SESSION,
          },
        ],
        {
          polisher: [INJECTION],
          deferred: [OUTSIDE],
          dropped: [
            { finding: UNPROVEN, because: "no-evidence" },
            { finding: SUGGESTION, because: "suggestion" },
          ],
        },
      ),
    ],
  },
  {
    name: "re-review reopened a finding the polisher said it fixed, but not one it declined",
    steps: [
      implemented(DONE),
      reviewRound(
        [
          {
            lens: "conventions",
            outcome: returned([NAMING]),
            session: LENS_SESSION,
          },
          {
            lens: "security",
            outcome: returned([INJECTION]),
            session: LENS_SESSION,
          },
        ],
        { polisher: [NAMING, INJECTION], deferred: [], dropped: [] },
      ),
      polished(1),
      {
        step: "full-checks",
        round: 0,
        checks: [{ check: "tests", outcome: { kind: "passed" } }],
      },
      {
        step: "review-round",
        round: 2,
        head: "7a9c2e4b6d8f0a3f1c9a7e5b2d4f6a8c0e1b3d5f",
        sandboxHead: "5f7a9c2e4b6d8f0a3f1c9a7e5b2d4f6a8c0e1b3d",
        lenses: [
          {
            lens: "conventions",
            outcome: returned([], [{ id: "conventions-3", resolved: false }]),
            session: LENS_SESSION,
          },
          {
            lens: "security",
            outcome: returned([], [{ id: "security-1", resolved: false }]),
            session: LENS_SESSION,
          },
        ],
        polisher: [],
        deferred: [],
        dropped: [],
        reopened: [INJECTION],
      },
    ],
  },
  {
    name: "lenses each had a problem, and it needs a human",
    steps: [
      implemented(DONE),
      reviewRound([
        {
          lens: "completeness",
          outcome: {
            kind: "no-result",
            problem: {
              kind: "fails-schema",
              detail: "✖ Invalid input\n  → at findings[0].category",
              block: BLOCK,
            },
            commits: 0,
            session: LENS_SESSION,
          },
          session: LENS_SESSION,
        },
        {
          lens: "conventions",
          outcome: {
            kind: "failed",
            reason: "claude-code exited with code 1:",
          },
        },
        {
          lens: "security",
          outcome: { kind: "ended-early", terminalReason: "max_turns" },
          session: LENS_SESSION,
        },
        {
          lens: "ui-ux",
          outcome: {
            kind: "out-of-step",
            reason: "it committed in the clone, not its lens copy",
          },
          session: LENS_SESSION,
        },
      ]),
    ],
    outcome: {
      kind: "needs-human",
      reason: "the security lens's agent call reached its maxTurns limit",
    },
  },
  {
    name: "polisher fixed one finding and declined another, then the full checks passed, and it drained",
    steps: [
      implemented(DONE),
      reviewRound(
        [
          {
            lens: "conventions",
            outcome: returned([NAMING]),
            session: LENS_SESSION,
          },
          {
            lens: "security",
            outcome: returned([INJECTION]),
            session: LENS_SESSION,
          },
        ],
        { polisher: [NAMING, INJECTION], deferred: [], dropped: [] },
      ),
      polished(1),
      {
        step: "full-checks",
        round: 0,
        checks: [{ check: "tests", outcome: { kind: "passed" } }],
      },
    ],
    outcome: DRAINED,
  },
  {
    name: "polisher proposed a subject for the commit of its fixes",
    steps: [
      implemented(DONE),
      {
        step: "polisher",
        round: 1,
        outcome: {
          kind: "returned",
          result: {
            dispositions: [
              {
                findingId: "security-1",
                outcome: "fixed",
                reason: "The id is checked against the story id pattern.",
              },
            ],
            subject: "fix(ledger): check story ids",
          },
          commits: 1,
        },
        declined: [],
      },
    ],
  },
  {
    name: "polisher said it fixed a finding with no commit, and it needs a human, its declined findings kept",
    steps: [implemented(DONE), polished(0)],
    outcome: {
      kind: "needs-human",
      reason:
        "the polisher said it fixed 1 finding, but no commit reached its branch",
    },
  },
  {
    name: "polisher gave a result that misses a finding, and reported no session",
    steps: [
      implemented(DONE),
      {
        step: "polisher",
        round: 1,
        outcome: {
          kind: "no-result",
          problem: {
            kind: "fails-schema",
            detail: "✖ no disposition for security-1\n  → at dispositions",
            block: BLOCK,
          },
          commits: 0,
          session: POLISHER_SESSION,
        },
        declined: [],
      },
    ],
  },
  {
    name: "implementer hit the subscription limit after a commit",
    steps: [
      implemented({
        kind: "rate-limited",
        limit: { window: "five-hour", resetsAt: "2026-12-13T05:10:00.000Z" },
        commits: 1,
        session: SESSION,
      }),
    ],
  },
  {
    name: "fixer hit the subscription limit, its stream giving no reset time and no session",
    steps: [
      TESTS_FAIL,
      {
        step: "fixer",
        round: 1,
        outcome: { kind: "rate-limited", commits: 0 },
      },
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
  {
    name: "JsonStoryRunRepository",
    arrange: async () =>
      new JsonStoryRunRepository({ root: (await createScratchRepo()).path }),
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

describe("JsonStoryRunRepository, at the edge", () => {
  test("writes a story run's file with every key in a fixed order, nulls included, indented 2 spaces, with LF line ends", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    // A story run in progress, its keys and its step's given in another order.
    const shuffled: StoryRun = {
      steps: [
        {
          outcome: {
            commits: 1,
            result: {
              summary: "Each agent call appends a line to ledger.txt.",
              criteria: [
                {
                  evidence: "ledger.test.ts passes.",
                  met: true,
                  criterion: CRITERION,
                },
              ],
              outcome: { kind: "done" },
            },
            kind: "returned",
          },
          step: "implementer",
        },
      ],
      storyBranch: STORY_BRANCH,
      number: 1,
      story: "ledger",
      feature: "accounting",
    };

    await storyRuns.save(shuffled);

    expect(await readFile(path.join(storyFolder, "1.json"), "utf8")).toBe(
      [
        "{",
        '  "feature": "accounting",',
        '  "story": "ledger",',
        '  "number": 1,',
        '  "storyBranch": "story/accounting/ledger",',
        '  "steps": [',
        "    {",
        '      "step": "implementer",',
        '      "session": null,',
        '      "outcome": {',
        '        "kind": "returned",',
        '        "result": {',
        '          "outcome": {',
        '            "kind": "done"',
        "          },",
        '          "criteria": [',
        "            {",
        '              "criterion": "Each agent call appends one line to the ledger.",',
        '              "met": true,',
        '              "evidence": "ledger.test.ts passes."',
        "            }",
        "          ],",
        '          "summary": "Each agent call appends a line to ledger.txt.",',
        '          "subject": null',
        "        },",
        '        "commits": 1',
        "      }",
        "    }",
        "  ],",
        '  "outcome": null',
        "}",
        "",
      ].join("\n"),
    );
  });

  test("writes the fix loop's steps with every key in a fixed order, nulls included", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    // The fix loop's steps, each with its keys given in another order.
    const shuffled: StoryRun = {
      ...(await storyRuns.start(LEDGER)),
      steps: [
        {
          fingerprint: [
            {
              failures: ["FAIL src/ledger.test.ts > appends a line"],
              exitCode: 1,
              check: "tests",
            },
          ],
          checks: [
            { outcome: { exitCode: 1, kind: "failed" }, check: "tests" },
          ],
          round: 0,
          step: "full-checks",
        },
        {
          outcome: { commits: 0, result: null, kind: "returned" },
          round: 1,
          step: "fixer",
        },
        {
          checks: [{ outcome: { kind: "passed" }, check: "tests" }],
          round: 1,
          step: "full-checks",
        },
      ],
    };

    await storyRuns.save(shuffled);

    const text = await readFile(path.join(storyFolder, "1.json"), "utf8");
    expect(text).toBe(
      [
        "{",
        '  "feature": "accounting",',
        '  "story": "ledger",',
        '  "number": 1,',
        '  "storyBranch": "story/accounting/ledger",',
        '  "steps": [',
        "    {",
        '      "step": "full-checks",',
        '      "round": 0,',
        '      "checks": [',
        "        {",
        '          "check": "tests",',
        '          "outcome": {',
        '            "kind": "failed",',
        '            "exitCode": 1',
        "          }",
        "        }",
        "      ],",
        '      "fingerprint": [',
        "        {",
        '          "check": "tests",',
        '          "exitCode": 1,',
        '          "failures": [',
        '            "FAIL src/ledger.test.ts > appends a line"',
        "          ]",
        "        }",
        "      ]",
        "    },",
        "    {",
        '      "step": "fixer",',
        '      "round": 1,',
        '      "session": null,',
        '      "outcome": {',
        '        "kind": "returned",',
        '        "result": null,',
        '        "commits": 0',
        "      }",
        "    },",
        "    {",
        '      "step": "full-checks",',
        '      "round": 1,',
        '      "checks": [',
        "        {",
        '          "check": "tests",',
        '          "outcome": {',
        '            "kind": "passed"',
        "          }",
        "        }",
        "      ],",
        '      "fingerprint": null',
        "    }",
        "  ],",
        '  "outcome": null',
        "}",
        "",
      ].join("\n"),
    );
  });

  test("writes a review round with every key in a fixed order, nulls included", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    // A re-review, its keys and its findings' given in another order.
    const { suggestedFix, summary, category, lens, id, ...more } = UNPROVEN;
    const unproven: Finding = {
      ...more,
      suggestedFix,
      summary,
      category,
      lens,
      id,
    };
    const { evidence, ...rest } = INJECTION;
    const injection: Finding = {
      ...(evidence === undefined
        ? {}
        : { evidence: { quote: evidence.quote, source: evidence.source } }),
      ...rest,
    };
    const shuffled: StoryRun = {
      ...(await storyRuns.start(LEDGER)),
      steps: [
        {
          dropped: [{ because: "no-evidence", finding: unproven }],
          deferred: [],
          polisher: [injection],
          lenses: [
            {
              outcome: {
                commits: 0,
                result: { earlier: [], findings: [unproven] },
                kind: "returned",
              },
              lens: "conventions",
            },
          ],
          sandboxHead: SANDBOX_HEAD,
          head: HEAD,
          round: 2,
          step: "review-round",
          reopened: [unproven],
        },
      ],
    };

    await storyRuns.save(shuffled);

    const text = await readFile(path.join(storyFolder, "1.json"), "utf8");
    expect(text).toBe(
      [
        "{",
        '  "feature": "accounting",',
        '  "story": "ledger",',
        '  "number": 1,',
        '  "storyBranch": "story/accounting/ledger",',
        '  "steps": [',
        "    {",
        '      "step": "review-round",',
        '      "round": 2,',
        `      "head": "${HEAD}",`,
        `      "sandboxHead": "${SANDBOX_HEAD}",`,
        '      "lenses": [',
        "        {",
        '          "lens": "conventions",',
        '          "session": null,',
        '          "outcome": {',
        '            "kind": "returned",',
        '            "result": {',
        '              "findings": [',
        "                {",
        '                  "id": "conventions-1",',
        '                  "lens": "conventions",',
        '                  "category": "convention",',
        '                  "summary": "The ledger\'s names don\'t follow the repo\'s style.",',
        '                  "file": null,',
        '                  "lines": null,',
        '                  "evidence": null,',
        '                  "suggestedFix": ""',
        "                }",
        "              ],",
        '              "earlier": []',
        "            },",
        '            "commits": 0',
        "          }",
        "        }",
        "      ],",
        '      "polisher": [',
        "        {",
        '          "id": "security-1",',
        '          "lens": "security",',
        '          "category": "security",',
        '          "summary": "The ledger\'s path comes from the story\'s id unchecked.",',
        '          "file": "src/ledger.ts",',
        '          "lines": "12-18",',
        '          "evidence": {',
        '            "source": "code",',
        '            "quote": "path.join(root, story.id)"',
        "          },",
        '          "suggestedFix": "Check the id against the story id pattern."',
        "        }",
        "      ],",
        '      "deferred": [],',
        '      "dropped": [',
        "        {",
        '          "finding": {',
        '            "id": "conventions-1",',
        '            "lens": "conventions",',
        '            "category": "convention",',
        '            "summary": "The ledger\'s names don\'t follow the repo\'s style.",',
        '            "file": null,',
        '            "lines": null,',
        '            "evidence": null,',
        '            "suggestedFix": ""',
        "          },",
        '          "because": "no-evidence"',
        "        }",
        "      ],",
        '      "reopened": [',
        "        {",
        '          "id": "conventions-1",',
        '          "lens": "conventions",',
        '          "category": "convention",',
        '          "summary": "The ledger\'s names don\'t follow the repo\'s style.",',
        '          "file": null,',
        '          "lines": null,',
        '          "evidence": null,',
        '          "suggestedFix": ""',
        "        }",
        "      ]",
        "    }",
        "  ],",
        '  "outcome": null',
        "}",
        "",
      ].join("\n"),
    );
  });

  test("writes the polisher's step with every key in a fixed order, nulls included", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    // The polisher's step with no session, its keys given in another order.
    const shuffled: StoryRun = {
      ...(await storyRuns.start(LEDGER)),
      steps: [
        {
          declined: [{ reason: DECLINED_BECAUSE, finding: UNPROVEN }],
          outcome: {
            commits: 0,
            result: {
              dispositions: [
                {
                  reason: DECLINED_BECAUSE,
                  outcome: "declined",
                  findingId: "conventions-1",
                },
              ],
            },
            kind: "returned",
          },
          round: 1,
          step: "polisher",
        },
      ],
    };

    await storyRuns.save(shuffled);

    const text = await readFile(path.join(storyFolder, "1.json"), "utf8");
    expect(text).toBe(
      [
        "{",
        '  "feature": "accounting",',
        '  "story": "ledger",',
        '  "number": 1,',
        '  "storyBranch": "story/accounting/ledger",',
        '  "steps": [',
        "    {",
        '      "step": "polisher",',
        '      "round": 1,',
        '      "session": null,',
        '      "outcome": {',
        '        "kind": "returned",',
        '        "result": {',
        '          "dispositions": [',
        "            {",
        '              "findingId": "conventions-1",',
        '              "outcome": "declined",',
        `              "reason": "${DECLINED_BECAUSE}"`,
        "            }",
        "          ],",
        '          "subject": null',
        "        },",
        '        "commits": 0',
        "      },",
        '      "declined": [',
        "        {",
        '          "finding": {',
        '            "id": "conventions-1",',
        '            "lens": "conventions",',
        '            "category": "convention",',
        '            "summary": "The ledger\'s names don\'t follow the repo\'s style.",',
        '            "file": null,',
        '            "lines": null,',
        '            "evidence": null,',
        '            "suggestedFix": ""',
        "          },",
        `          "reason": "${DECLINED_BECAUSE}"`,
        "        }",
        "      ]",
        "    }",
        "  ],",
        '  "outcome": null',
        "}",
        "",
      ].join("\n"),
    );
  });

  test("writes an agent call that hit the subscription limit with every key in a fixed order, nulls included", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    // Two fixer calls that hit the limit, their keys given in another order.
    const shuffled: StoryRun = {
      ...(await storyRuns.start(LEDGER)),
      steps: [
        {
          outcome: {
            session: FIXER_SESSION,
            commits: 1,
            limit: {
              resetsAt: "2026-12-13T05:10:00.000Z",
              window: "five-hour",
            },
            kind: "rate-limited",
          },
          round: 1,
          step: "fixer",
        },
        {
          outcome: { commits: 0, kind: "rate-limited" },
          round: 2,
          step: "fixer",
        },
      ],
    };

    await storyRuns.save(shuffled);

    const text = await readFile(path.join(storyFolder, "1.json"), "utf8");
    expect(text).toBe(
      [
        "{",
        '  "feature": "accounting",',
        '  "story": "ledger",',
        '  "number": 1,',
        '  "storyBranch": "story/accounting/ledger",',
        '  "steps": [',
        "    {",
        '      "step": "fixer",',
        '      "round": 1,',
        '      "session": null,',
        '      "outcome": {',
        '        "kind": "rate-limited",',
        '        "limit": {',
        '          "window": "five-hour",',
        '          "resetsAt": "2026-12-13T05:10:00.000Z"',
        "        },",
        '        "commits": 1,',
        `        "session": "${FIXER_SESSION}"`,
        "      }",
        "    },",
        "    {",
        '      "step": "fixer",',
        '      "round": 2,',
        '      "session": null,',
        '      "outcome": {',
        '        "kind": "rate-limited",',
        '        "limit": null,',
        '        "commits": 0,',
        '        "session": null',
        "      }",
        "    }",
        "  ],",
        '  "outcome": null',
        "}",
        "",
      ].join("\n"),
    );
  });

  test("leaves a story run's last save as it was, and no other file, when a save is cut short", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    const started = await storyRuns.start(LEDGER);
    const real =
      await vi.importActual<typeof import("node:fs/promises")>(
        "node:fs/promises",
      );
    // The disk fills halfway through the file.
    vi.mocked(writeFile).mockImplementationOnce(async (file, data) => {
      const text = typeof data === "string" ? data : "";
      await real.writeFile(file, text.slice(0, text.length / 2));
      throw fileSystemError("ENOSPC", "no space left on device, write");
    });

    await expect(
      storyRuns.save({ ...started, steps: [implemented(DONE)] }),
    ).rejects.toThrow("ENOSPC");

    expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
      kind: "found",
      storyRun: started,
    });
    expect(await readdir(storyFolder)).toEqual(["1.json"]);
  });

  test("passes over a temp file that a drain killed mid-save left, and any file not named for a story run", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    const first = await storyRuns.start(LEDGER);
    await writeFile(
      path.join(storyFolder, ".2.json.0b5e7c1a.tmp"),
      '{\n  "feature": "accou',
    );
    await writeFile(path.join(storyFolder, "3.json.orig"), "{}\n");
    await writeFile(path.join(storyFolder, "notes.json"), "{}\n");

    const read = await storyRuns.latest("accounting", "ledger");
    const next = await storyRuns.start(LEDGER);

    expect({ read, next: next.number }).toStrictEqual({
      read: { kind: "found", storyRun: first },
      next: 2,
    });
  });

  test("saves a story run whose file is locked for a moment, as Windows' antivirus and indexer lock files", async () => {
    const { storyRuns } = await jsonStoryRunRepository();
    const started = await storyRuns.start(LEDGER);
    const locked = fileSystemError("EPERM", "operation not permitted, rename");
    vi.mocked(rename)
      .mockRejectedValueOnce(locked)
      .mockRejectedValueOnce(locked);
    const next: StoryRun = { ...started, steps: [implemented(DONE)] };

    await storyRuns.save(next);

    expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
      kind: "found",
      storyRun: next,
    });
  });

  test("gives up on a story run whose file stays locked, and leaves its last save as it was, and no other file", async () => {
    const { storyRuns, storyFolder } = await jsonStoryRunRepository();
    const started = await storyRuns.start(LEDGER);
    vi.mocked(rename).mockRejectedValue(
      fileSystemError("EPERM", "operation not permitted, rename"),
    );

    await expect(
      storyRuns.save({ ...started, steps: [implemented(DONE)] }),
    ).rejects.toThrow("EPERM");

    vi.mocked(rename).mockReset();
    expect(await storyRuns.latest("accounting", "ledger")).toStrictEqual({
      kind: "found",
      storyRun: started,
    });
    expect(await readdir(storyFolder)).toEqual(["1.json"]);
  });

  test.each([
    ["isn't JSON", '{\n  "feature": "accounting",\n'],
    ["isn't a story run", '{ "feature": "accounting", "story": "ledger" }\n'],
  ])(
    "reads a story run whose file %s as unreadable, naming the file",
    async (_, text) => {
      const { storyRuns, storyFolder } = await jsonStoryRunRepository();
      await mkdir(storyFolder, { recursive: true });
      await writeFile(path.join(storyFolder, "1.json"), text);

      const reason: unknown = expect.stringContaining(
        path.join(
          ".sandcastle-drain",
          "runs",
          "story-runs",
          "accounting",
          "ledger",
          "1.json",
        ),
      );
      expect(await storyRuns.latest("accounting", "ledger")).toEqual({
        kind: "unreadable",
        reason,
      });
    },
  );

  test("can't save a story run where its folder can't be made", async () => {
    const { storyRuns, repo } = await jsonStoryRunRepository();
    const runs = path.join(repo.path, ".sandcastle-drain", "runs");
    await mkdir(runs, { recursive: true });
    await writeFile(path.join(runs, "story-runs"), "");

    await expect(storyRuns.start(LEDGER)).rejects.toThrow(/story-runs/u);
  });

  test("adds .sandcastle-drain/runs/ to the repo's info/exclude before its first save, and only once, over two drains", async () => {
    const { storyRuns, repo } = await jsonStoryRunRepository();
    const exclude = path.resolve(
      repo.path,
      await repo.git("rev-parse", "--git-path", "info/exclude"),
    );
    const real =
      await vi.importActual<typeof import("node:fs/promises")>(
        "node:fs/promises",
      );
    let excludedAtFirstSave = "";
    vi.mocked(writeFile).mockImplementationOnce(async (file, data, options) => {
      excludedAtFirstSave = await readFile(exclude, "utf8");
      await real.writeFile(file, data, options);
    });

    const started = await storyRuns.start(LEDGER);
    await storyRuns.save({ ...started, outcome: NEEDS_HUMAN });
    // The next drain's.
    await new JsonStoryRunRepository({ root: repo.path }).start(LEDGER);

    expect({
      atFirstSave: excludedAtFirstSave
        .split("\n")
        .includes(".sandcastle-drain/runs/"),
      times: (await readFile(exclude, "utf8"))
        .split("\n")
        .filter((line) => line === ".sandcastle-drain/runs/").length,
      status: await repo.git("status", "--porcelain"),
    }).toEqual({ atFirstSave: true, times: 1, status: "" });
  });
});

/**
 * A JsonStoryRunRepository on a scratch repo: `storyFolder` is the folder
 * of the ledger story's story runs, which doesn't exist yet.
 */
async function jsonStoryRunRepository() {
  const repo = await createScratchRepo();
  return {
    storyRuns: new JsonStoryRunRepository({ root: repo.path }),
    repo,
    storyFolder: path.join(
      repo.path,
      ".sandcastle-drain",
      "runs",
      "story-runs",
      "accounting",
      "ledger",
    ),
  };
}

/** A file system error with this code, as Node words it. */
function fileSystemError(code: string, message: string): Error {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}
