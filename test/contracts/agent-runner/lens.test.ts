// The AgentRunner contract's suite (.claude/rules/testing.md), for the lenses
// and their copies.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import type { AgentRunner } from "../../../src/application/contracts/agent-runner/agent-runner.ts";
import { FakeAgentRunner } from "../../../src/application/contracts/agent-runner/fakes/fake-agent-runner.ts";
import type { LensCopies } from "../../../src/application/contracts/agent-runner/types/lens-copies.ts";
import type { LensInput } from "../../../src/application/contracts/agent-runner/types/lens-input.ts";
import type { AgentCallOutcome } from "../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentCall } from "../../../src/domain/agents/agent-call/agent-call.ts";
import type { LensResult } from "../../../src/domain/agents/lens-result/lens-result.ts";
import { LENSES } from "../../../src/domain/agents/lens/constants/lenses.ts";
import type { Lens } from "../../../src/domain/agents/lens/lens.ts";
import type { EarlierFinding } from "../../../src/domain/review/earlier-finding/earlier-finding.ts";
import { AGENT_CALL_MARKER } from "../../../src/infrastructure/sandcastle-agent-runner/constants/agent-call-marker.ts";
import type { ResultFields } from "../../stub-claude/types/result-fields.ts";
import type { StreamStep } from "../../stub-claude/types/stream-step.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { flagValue } from "../../utils/flag-value.ts";
import { tempFolder } from "../../utils/temp-folder.ts";
import { anyText } from "./constants/any-text.ts";
import { COVERING } from "./constants/covering.ts";
import { FIVE_HOUR_LIMIT } from "./constants/five-hour-limit.ts";
import { injection } from "./constants/injection.ts";
import { LEDGER_STORY } from "./constants/ledger-story.ts";
import { lensInput } from "./constants/lens-input.ts";
import { LIMIT_HIT } from "./constants/limit-hit.ts";
import { LIMIT_RETRY_TEXT } from "./constants/limit-retry-text.ts";
import { NOTHING_FOUND } from "./constants/nothing-found.ts";
import { polisherInput } from "./constants/polisher-input.ts";
import { POLISHER_TEXT } from "./constants/polisher-text.ts";
import { RETRY_TEXT } from "./constants/retry-text.ts";
import { SANDBOX_TIMEOUT } from "./constants/sandbox-timeout.ts";
import { SESSION_LIMIT } from "./constants/session-limit.ts";
import { SETTINGS } from "./constants/settings.ts";
import { STORY_BRANCH } from "./constants/story-branch.ts";
import { TURN_LIMIT } from "./constants/turn-limit.ts";
import { base64Files } from "./utils/base64-files.ts";
import { isAgentCall } from "./utils/is-agent-call.ts";
import { onlyPrompt } from "./utils/only-prompt.ts";
import { sandcastleRunner } from "./utils/sandcastle-runner.ts";
import { taggedLens } from "./utils/tagged-lens.ts";
import { taggedPolisher } from "./utils/tagged-polisher.ts";
import { textContaining } from "./utils/text-containing.ts";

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
    /** Its stream's events, in place of the reply alone. */
    readonly stream?: readonly StreamStep[];
    readonly exitCode?: number;
    /** Its `result` event's fields, over the stub's defaults. */
    readonly result?: ResultFields;
    /** The fields its `result` event leaves out. */
    readonly resultWithout?: readonly (keyof ResultFields)[];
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

type Implementation = {
  readonly name: string;
  /** An agent runner on which the ledger story's security lens does what the scenario says. */
  readonly arrangeLens: (scenario: LensScenario) => Promise<AgentRunner>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeAgentRunner",
    arrangeLens: async ({ outcomes }) =>
      new FakeAgentRunner({
        ledger: {
          kind: "opens",
          implementer: new Error("The lenses' tests run no implementer."),
          lenses: { security: outcomes },
        },
      }),
  },
  {
    name: "SandcastleAgentRunner",
    arrangeLens: async ({ replies }) =>
      (
        await sandcastleRunner(
          replies.map(
            ({ reply, stream, exitCode, result, resultWithout }, index) => ({
              ...(index === 0
                ? { promptContains: SECURITY_TEXT, sessionId: LENS_SESSION }
                : { promptContains: RETRY_TEXT, matchesBefore: index - 1 }),
              stream: stream ?? [{ text: reply }],
              ...(exitCode === undefined ? {} : { exitCode }),
              ...(result === undefined ? {} : { result }),
              ...(resultWithout === undefined ? {} : { resultWithout }),
            }),
          ),
        )
      ).runner,
  },
];

/** Text that the security lens's prompt holds, and no other's. */
const SECURITY_TEXT = "You are drain's security lens.";

/** The session the ledger story's security lens reports. */
const LENS_SESSION = "1e45e55a-1ed9-4c4e-8f00-000000000004";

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
          earlier: [],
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
          earlier: [],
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
        earlier: [],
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
        result: { findings: [], earlier: [] },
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
    name: "hits the subscription limit",
    replies: [{ reply: SESSION_LIMIT, ...LIMIT_HIT }],
    outcomes: [
      {
        kind: "rate-limited",
        limit: FIVE_HOUR_LIMIT,
        commits: 0,
        session: LENS_SESSION,
      },
    ],
  },
  {
    name: "numbers its findings on from those it returned in earlier rounds",
    told: { numberFrom: 3 },
    replies: [{ reply: taggedLens({ findings: [injection], earlier: [] }) }],
    outcomes: [
      {
        kind: "returned",
        result: {
          findings: [{ ...injection, id: "security-3", lens: "security" }],
          earlier: [],
        },
        commits: 0,
      },
    ],
  },
  {
    name: "answers each of its earlier findings once, in its result's earlier",
    told: RE_REVIEW,
    replies: [
      {
        reply: taggedLens({
          findings: [],
          earlier: [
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
          earlier: [
            { id: "security-2", resolved: false },
            { id: "security-1", resolved: true },
          ],
        },
        commits: 0,
      },
    ],
  },
  answersFailSchema(
    "misses one of its earlier findings in its answers",
    RE_REVIEW,
    [{ id: "security-1", resolved: true }],
    "✖ no answer for security-2\n  → at earlier",
  ),
  answersFailSchema(
    "answers a finding that isn't one of its earlier ones",
    RE_REVIEW,
    [
      { id: "security-1", resolved: true },
      { id: "security-2", resolved: true },
      { id: "security-9", resolved: false },
    ],
    "✖ security-9 isn't one of its earlier findings\n  → at earlier",
  ),
  answersFailSchema(
    "answers one of its earlier findings twice",
    RE_REVIEW,
    [
      { id: "security-1", resolved: true },
      { id: "security-2", resolved: false },
      { id: "security-1", resolved: false },
    ],
    "✖ security-1 is answered 2 times\n  → at earlier",
  ),
  answersFailSchema(
    "answers anything in a story's first round, which has no earlier findings",
    {},
    [{ id: "security-1", resolved: true }],
    "✖ security-1 isn't one of its earlier findings\n  → at earlier",
  ),
  {
    name: "misses an earlier finding, then answers each on its result retry, its findings numbered on from earlier rounds",
    told: RE_REVIEW,
    replies: [
      {
        reply: taggedLens({
          findings: [injection],
          earlier: [{ id: "security-1", resolved: true }],
        }),
      },
      {
        reply: taggedLens({
          findings: [injection],
          earlier: [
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
          detail: "✖ no answer for security-2\n  → at earlier",
          block: "",
        },
        commits: 0,
        session: LENS_SESSION,
      },
      {
        kind: "returned",
        result: {
          findings: [{ ...injection, id: "security-3", lens: "security" }],
          earlier: [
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
      { reply: taggedLens({ findings: [], earlier: [] }) },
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
        result: { findings: [], earlier: [] },
        commits: 0,
      },
    ],
  },
];

/**
 * A lens scenario whose answers, its result's `earlier`, don't cover the lens's
 * earlier findings,
 * which fails the lens's result schema.
 */
function answersFailSchema(
  name: string,
  told: LensScenario["told"],
  answers: LensResult["earlier"],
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
    replies: [{ reply: taggedLens({ findings: [], earlier: answers }) }],
    outcomes: [outcome],
    // The block is the reply's, which a runner that runs no lens hasn't.
    expected: { ...outcome, problem: { ...problem, block: anyText } },
  };
}

describe.each(implementations)("$name", ({ arrangeLens }) => {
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
});

describe("SandcastleAgentRunner, on a lens's limit retry", () => {
  test(
    "resumes the session the limit stopped in the lens's copy, with the editing tools still disallowed, says the limit has reset, and says nothing of commits",
    async () => {
      const { runner, stub, sandboxProvider } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          sessionId: LENS_SESSION,
          ...LIMIT_HIT,
        },
        {
          promptContains: LIMIT_RETRY_TEXT,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
        },
      ]);

      const [, retry] = await review(runner, 2);

      const [, invocation] = await stub.invocations();
      expect({
        retry: retry?.outcome.kind,
        cwd: invocation?.cwd,
        resume: flagValue(invocation?.args ?? [], "--resume"),
        disallowed: flagValue(invocation?.args ?? [], "--disallowedTools"),
        prompt: invocation?.prompt,
      }).toEqual({
        retry: "returned",
        cwd: path.join(
          sandboxProvider.root,
          "s",
          "ledger",
          "lenses",
          "security",
        ),
        resume: LENS_SESSION,
        disallowed: "Edit,Write,NotebookEdit",
        prompt: [
          "The subscription limit has reset, so you can go on.",
          "",
          "Carry on where you stopped. When you're done, end your reply with your <lens-result> block, as you were asked.",
        ].join("\n"),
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
                earlier: [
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
        "Answer each exactly once in `earlier`, by its id",
        "<finding id=\"security-1\">\nThe security lens found a security problem: The ledger's path comes from the story's id unchecked.",
        "</finding>\n\nThe polisher fixed it: The id is checked against the story id pattern.",
        '<finding id="security-2">\nThe security lens found a test gap: Nothing tests a story id with a slash.\n</finding>\n\nThe polisher declined it: The story\'s ids have no slashes.',
      ]) {
        expect(prompt).toContain(text);
      }
      expect(prompt).not.toContain("`earlier` stays empty.");
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a lens's prompt in a story's first round says its result's earlier stays empty",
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
        empty: prompt.includes("`earlier` stays empty."),
        earlier: prompt.includes("<finding id="),
        sincePrevious: prompt.includes("the previous review round"),
      }).toEqual({ empty: true, earlier: false, sincePrevious: false });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a result retry of a lens's resumes its session, still with Edit, Write and NotebookEdit disallowed, and says which earlier finding its answers miss",
    async () => {
      const { runner, stub } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          sessionId: LENS_SESSION,
          stream: [
            {
              text: taggedLens({
                findings: [],
                earlier: [{ id: "security-1", resolved: true }],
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
                earlier: [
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
      expect(flagValue(invocation?.args ?? [], "--disallowedTools")).toBe(
        "Edit,Write,NotebookEdit",
      );
      for (const text of [
        "Structured output tag <lens-result> failed schema validation",
        "✖ no answer for security-2\n  → at earlier",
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
      saved: "The sandbox made no commits since it opened",
    },
    {
      name: "writes into the story's clone, then hits the subscription limit",
      call: {
        uncommitted: { "../../repo/sneaky.txt": "sneaky\n" },
        ...LIMIT_HIT,
      },
      reason: textContaining("it changed the sandbox's clone: sneaky.txt"),
      saved: "The sandbox made no commits since it opened",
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
      saved: "The sandbox's commits since it opened are in ",
    },
  ])(
    "a lens that $name leaves its branch out of step, and the reason says where the sandbox's commits are saved",
    async ({ call, reason, saved }) => {
      const { runner } = await sandcastleRunner([
        {
          promptContains: SECURITY_TEXT,
          stream: [{ text: taggedLens(NOTHING_FOUND) }],
          ...call,
        },
      ]);

      const [made] = await review(runner, 1);

      expect(made?.outcome).toEqual({ kind: "out-of-step", reason });
      expect(made?.outcome).toEqual({
        kind: "out-of-step",
        reason: textContaining(`. ${saved}`),
      });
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

/** A commit a lens makes in its copy, which must never reach the story. */
const PROBE_COMMIT = {
  message: "test: probe the ledger",
  files: { "probe.txt": "probing\n" },
};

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

/**
 * Opens the ledger story's sandbox, adds a copy for its security lens, runs
 * the lens and each of its retries, up to `calls` agent calls in all, each
 * told `told`, then removes the copy and closes the sandbox. A call that
 * gives no result gets a result retry, and one that hits the subscription
 * limit with a session a limit retry.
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
      made.push(await copies.retryLens("security", told, retry, SETTINGS));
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
