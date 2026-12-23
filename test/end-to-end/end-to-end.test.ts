// The end-to-end test (.claude/rules/testing.md): `drain run` drains a small
// feature in a scratch repo through real sandcastle and host git, with the
// stub `claude` and the test sandbox provider. Each story of the walking
// skeleton extends it.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { expect, test } from "vitest";
import { AGENT_CALL_MARKER } from "../../src/infrastructure/sandcastle-agent-runner/constants/agent-call-marker.ts";
import { PRE_COMPACT_HOOK } from "../../src/infrastructure/sandcastle-agent-runner/constants/pre-compact-hook.ts";
import { installStubClaude } from "../stub-claude/stub-claude.ts";
import type { ModelUsage } from "../stub-claude/types/model-usage.ts";
import type { ScratchRepo } from "../types/scratch-repo.ts";
import { flagValue } from "../utils/flag-value.ts";
import { runNode } from "../utils/run-node.ts";
import { createScratchRepo } from "../utils/scratch-repo.ts";
import { tempFolder } from "../utils/temp-folder.ts";

const DRAIN_CLI = path.join(import.meta.dirname, "drain-cli.ts");

// Each story opens a sandbox, whose commands Windows runs through Git for
// Windows' sh, which is slow to start.
const DRAIN_TIMEOUT = 180_000;

/**
 * Text of each story's own, which the prompts of its own agent calls hold and
 * no other story's do. A scripted call matches it with its step's role line.
 */
const LEDGER_TEXT = "Every agent call appends a line to ledger.txt.";
const REPORT_TEXT = "The report sums up the ledger's lines per story.";
const TOTAL_TEXT = "The total adds up each story's tokens.";

const LEDGER_SUMMARY =
  "Added ledger.txt, with a line for each call, and notes.";
/** The ledger implementer's subject for its squash commit, unlike its own commit's. */
const LEDGER_SUBJECT = "feat(ledger): keep a ledger of agent calls";

/** The session the ledger's implementer reports. */
const LEDGER_SESSION = "1ed9e5e5-5e55-4c4e-8f00-000000000006";

/** The implementer's model when the config sets none. */
const MODEL = "claude-opus-5-5";

/** What each agent call of the stub's took, by itself (ADR 0008). */
const LEDGER_USAGE: ModelUsage = {
  inputTokens: 1_204,
  outputTokens: 18_311,
  cacheReadInputTokens: 402_118,
  cacheCreationInputTokens: 61_870,
  costUSD: 2.5,
};
const RETRY_USAGE: ModelUsage = {
  inputTokens: 310,
  outputTokens: 1_250,
  cacheReadInputTokens: 52_000,
  cacheCreationInputTokens: 4_100,
  costUSD: 0.25,
};
const REPORT_USAGE: ModelUsage = {
  inputTokens: 2_048,
  outputTokens: 9_216,
  cacheReadInputTokens: 210_000,
  cacheCreationInputTokens: 30_720,
  costUSD: 1.75,
};

/** The least config drain starts with: one full check. */
const FULL_CHECK = "checks:\n  full:\n    - name: tests\n      run: 'true'";

/**
 * A config whose setup and full check work only in a story's sandbox: the
 * check needs the setup's ignored file, and a file that only the fixer
 * commits.
 */
const CHECKS = [
  "setup: mkdir -p node_modules && echo ready > node_modules/.setup",
  "checks:",
  "  fast:",
  "    - name: ledger",
  "      run: test -f ledger.txt",
  "  full:",
  "    - name: fixed",
  `      run: 'test -f node_modules/.setup && test -f fixed.txt || { echo "FAIL fixed.txt is missing"; exit 1; }'`,
].join("\n");

/** Text that every result retry's prompt holds. */
const RETRY_TEXT =
  "Your previous response did not produce valid structured output.";

/** Text that every limit retry's prompt holds. */
const LIMIT_RETRY_TEXT = "The subscription limit has reset";

/** What Claude Code prints in place of a reply at the subscription limit. */
const SESSION_LIMIT = "You've hit your session limit · resets 4:30am (UTC)";

/** Text that every implementer's prompt holds. */
const IMPLEMENTER_TEXT = "You are the implementer";

/** Text that the fixer's first prompt holds. */
const FIXER_TEXT = "You are the fixer";

/** The lenses that review the ledger: every lens but UI/UX. */
const REVIEWING = ["completeness", "conventions", "security"] as const;

/** The first line of a lens's prompt, which its scripted call matches. */
function lensText(lens: string): string {
  return `You are drain's ${lens} lens.`;
}

/** The session each of the ledger's lenses reports. */
const LENS_SESSIONS = {
  completeness: "1e45e55a-5e55-4c4e-8f00-000000000007",
  conventions: "1e45e55a-5e55-4c4e-8f00-000000000008",
  security: "1e45e55a-5e55-4c4e-8f00-000000000009",
} as const;

/** What each of the ledger's lenses took. */
const LENS_USAGE: ModelUsage = {
  inputTokens: 512,
  outputTokens: 4_096,
  cacheReadInputTokens: 96_000,
  cacheCreationInputTokens: 8_192,
  costUSD: 0.5,
};

/**
 * What the ledger's lenses report in its first review round, as each lens's
 * agent prints it: findings that triage defers or drops, and two that it
 * routes to the polisher, which fixes one and declines the other.
 */
const LENS_FINDINGS = {
  completeness: [
    {
      // About a file the story didn't change, so deferred.
      category: "design",
      summary: "The README doesn't say where the ledger is.",
      file: "README.md",
      lines: "1",
      evidence: { source: "code", quote: "# Scratch repo" },
      suggestedFix: "Name ledger.txt in the README.",
    },
    {
      category: "suggestion",
      summary: "ledger.txt could hold JSON lines.",
      file: "ledger.txt",
      evidence: { source: "code", quote: "one line per agent call" },
    },
  ],
  conventions: [
    {
      category: "performance",
      summary: "totals.csv is written whole for each story.",
      file: "totals.csv",
      evidence: { source: "code", quote: "ledger,120" },
      suggestedFix: "Append a row instead.",
    },
    {
      // No evidence, so dropped.
      category: "convention",
      summary: "notes.txt has CRLF line ends.",
      file: "notes.txt",
      evidence: null,
    },
    {
      // Routed to the polisher, which declines it.
      category: "convention",
      summary: "ledger.txt's line has no full stop, as the repo's lines do.",
      file: "ledger.txt",
      lines: "1",
      evidence: { source: "code", quote: "one line per agent call" },
      suggestedFix: "End the line with a full stop.",
    },
  ],
  security: [
    {
      category: "accessibility",
      summary: "The ledger has no header row for a screen reader.",
      file: "ledger.txt",
      evidence: { source: "code", quote: "one line per agent call" },
    },
    {
      // Routed to the polisher, which fixes it.
      category: "security",
      summary:
        "totals.csv takes a story's id unquoted, so a comma adds a column.",
      file: "totals.csv",
      lines: "2",
      evidence: { source: "code", quote: "ledger,120" },
      suggestedFix: "Quote each story's id.",
    },
  ],
} as const;

/**
 * The lenses that review the ledger again, after the polisher's commit: the
 * session each reports, and its answer to its finding that went to the
 * polisher. They find nothing new, so the story drains. Completeness doesn't
 * re-run, since none of its findings went to the polisher.
 */
const RE_REVIEWING = {
  conventions: {
    session: "1e45e55a-5e55-4c4e-8f00-00000000000b",
    // The polisher declined it, so it stays with a person: it isn't reopened.
    earlier: [{ id: "conventions-3", resolved: false }],
  },
  security: {
    session: "1e45e55a-5e55-4c4e-8f00-00000000000c",
    earlier: [{ id: "security-2", resolved: true }],
  },
} as const;

/** Text that the polisher's prompt holds. */
const POLISHER_TEXT = "You are the polisher";

/** The session the ledger's polisher reports. */
const POLISHER_SESSION = "9015e55a-5e55-4c4e-8f00-00000000000a";

/** What the ledger's polisher took. */
const POLISHER_USAGE: ModelUsage = {
  inputTokens: 640,
  outputTokens: 5_120,
  cacheReadInputTokens: 80_000,
  cacheCreationInputTokens: 10_240,
  costUSD: 0.75,
};

/** The ledger's polisher's answers to the two findings routed to it. */
const DISPOSITIONS = [
  {
    findingId: "conventions-3",
    outcome: "declined",
    reason:
      "The line's text is the story's own, so a full stop would change it.",
  },
  {
    findingId: "security-2",
    outcome: "fixed",
    reason: "Each story's id is quoted.",
  },
] as const;

/** The session the ledger's fixer reports. */
const FIXER_SESSION = "f12e5e55-1ed9-4c4e-8f00-000000000006";

/** What the ledger's fixer took. */
const FIXER_USAGE: ModelUsage = {
  inputTokens: 820,
  outputTokens: 6_400,
  cacheReadInputTokens: 120_000,
  cacheCreationInputTokens: 15_360,
  costUSD: 0.9,
};

/** The first line of a feature review lens's prompt, which its scripted call matches. */
function featureLensText(lens: string): string {
  return `You are drain's ${lens} lens for the feature review.`;
}

/** The session each of the feature review's lenses reports. */
const FEATURE_LENS_SESSIONS = {
  completeness: "fea7e5e5-5e55-4c4e-8f00-00000000000d",
  conventions: "fea7e5e5-5e55-4c4e-8f00-00000000000e",
  security: "fea7e5e5-5e55-4c4e-8f00-00000000000f",
} as const;

/**
 * What the feature review's lenses report, as each lens's agent prints it:
 * a gap against the feature's description and a convention, which triage
 * routes to the polisher, and a design finding about a file the feature
 * didn't change, which it defers.
 */
const FEATURE_LENS_FINDINGS = {
  completeness: [
    {
      // Routed to the polisher, which fixes it.
      category: "acceptance gap",
      summary: "The ledger keeps no count of tokens, as the feature asks.",
      file: "ledger.txt",
      lines: "1",
      evidence: {
        source: "feature description",
        quote: "Keep count of tokens.",
      },
      suggestedFix: "Add each agent call's tokens to its line.",
    },
  ],
  conventions: [
    {
      // About a file the feature didn't change, so deferred.
      category: "design",
      summary: "The README doesn't say how drain keeps count.",
      file: "README.md",
      lines: "1",
      evidence: { source: "code", quote: "# Scratch repo" },
      suggestedFix: "Say in the README where the ledger is.",
    },
  ],
  security: [
    {
      // Routed to the polisher, which declines it.
      category: "convention",
      summary: "totals.csv's header names no unit.",
      file: "totals.csv",
      lines: "1",
      evidence: { source: "code", quote: "story,tokens" },
      suggestedFix: "Name the unit in the header.",
    },
  ],
} as const;

/** Text that the feature review's polisher's prompt holds. */
const FEATURE_POLISHER_TEXT = "You are the feature review's polisher";

/** The session the feature review's polisher reports. */
const FEATURE_POLISHER_SESSION = "fea7e5e5-5e55-4c4e-8f00-000000000010";

/** The subject the feature review's polisher proposes for its commit. */
const FEATURE_REVIEW_SUBJECT = "feat(ledger): count each agent call's tokens";

/** The feature review's polisher's answers to the two findings routed to it. */
const FEATURE_DISPOSITIONS = [
  {
    findingId: "completeness-1",
    outcome: "fixed",
    reason: "Each line counts its call's tokens.",
  },
  {
    findingId: "security-1",
    outcome: "declined",
    reason: "The header is the story's own, so it stays as it is.",
  },
] as const;

test(
  "drains a feature of three stories: one is drained, one needs a human, and the one that depends on it is skipped, then and in a second drain",
  async () => {
    const stories = {
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
      "02-report.md": story("Sum up a drain", REPORT_TEXT),
      "03-total.md": story("Total each story's tokens", TOTAL_TEXT, {
        dependencies: ["report"],
      }),
    };
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      ...stories,
    });
    await commitOn(repo, "main", {
      // A file stored with CRLF, which the ledger's implementer edits.
      "totals.csv": "story,tokens\r\nledger,0\r\n",
      // What the setup writes, which no patch may carry.
      ".gitignore": "node_modules/\n",
      // The checks, and the implementer's settings over its defaults.
      ".sandcastle-drain/config.yaml": [
        CHECKS,
        // So UI/UX is listed, but doesn't apply to the ledger.
        "ui:",
        '  - "src/ui/**"',
        "steps:",
        "  implementer:",
        "    maxTurns: 150",
        "    compactAt: 300000",
        "",
      ].join("\n"),
    });
    await pushToOrigin(repo);
    // A person's work in progress, which the drain mustn't touch.
    await writeFile(path.join(repo.path, "staged.txt"), "Staged.\n");
    await repo.git("add", "staged.txt");
    await writeFile(path.join(repo.path, "README.md"), "# Changed\n");
    await writeFile(path.join(repo.path, "untracked.txt"), "Untracked.\n");
    const before = await untouched(repo);
    const stub = await installStubClaude({
      calls: [
        {
          promptContains: [IMPLEMENTER_TEXT, LEDGER_TEXT],
          commits: [
            {
              message: "feat(ledger): record every agent call",
              files: {
                "ledger.txt": "one line per agent call\n",
                "notes.txt": "Written on Windows.\r\nWith CRLF.\r\n",
                "totals.csv": "story,tokens\r\nledger,120\r\n",
              },
            },
          ],
          // Work the implementer didn't commit, which drain keeps in the
          // story run's logs and off the feature branch.
          uncommitted: { "scratch.txt": "Scratch work.\n" },
          sessionId: LEDGER_SESSION,
          // It forgets its result, so drain retries it.
          stream: [{ text: "Done." }],
          result: {
            num_turns: 9,
            modelUsage: { [MODEL]: LEDGER_USAGE },
            model_usage_since_last_result: { [MODEL]: LEDGER_USAGE },
          },
        },
        {
          promptContains: RETRY_TEXT,
          stream: [
            {
              text: result({
                outcome: "done",
                criteria: [
                  {
                    criterion: "It works.",
                    met: true,
                    evidence: "ledger.txt has a line.",
                  },
                ],
                summary: LEDGER_SUMMARY,
                subject: LEDGER_SUBJECT,
              }),
            },
          ],
          // The session's running total, which drain mustn't count again.
          result: {
            num_turns: 2,
            modelUsage: {
              [MODEL]: {
                inputTokens: 1_514,
                outputTokens: 19_561,
                cacheReadInputTokens: 454_118,
                cacheCreationInputTokens: 65_970,
                costUSD: 2.75,
              },
            },
            model_usage_since_last_result: { [MODEL]: RETRY_USAGE },
          },
        },
        {
          // The full check fails until the fixer commits the file it needs.
          promptContains: FIXER_TEXT,
          commits: [
            {
              message: "fix(ledger): add fixed.txt",
              files: { "fixed.txt": "Fixed.\n" },
            },
          ],
          sessionId: FIXER_SESSION,
          stream: [{ text: "Added fixed.txt, which the check needs." }],
          result: {
            num_turns: 3,
            modelUsage: { [MODEL]: FIXER_USAGE },
            model_usage_since_last_result: { [MODEL]: FIXER_USAGE },
          },
        },
        {
          promptContains: POLISHER_TEXT,
          commits: [
            {
              message: "fix(ledger): quote each story's id",
              files: { "polished.txt": "Quoted each story's id.\n" },
            },
          ],
          sessionId: POLISHER_SESSION,
          stream: [
            {
              text: `Polished.\n\n<polisher-result>\n${JSON.stringify({ dispositions: DISPOSITIONS })}\n</polisher-result>`,
            },
          ],
          result: {
            num_turns: 6,
            modelUsage: { [MODEL]: POLISHER_USAGE },
            model_usage_since_last_result: { [MODEL]: POLISHER_USAGE },
          },
        },
        ...REVIEWING.map((lens) => ({
          promptContains: lensText(lens),
          sessionId: LENS_SESSIONS[lens],
          // The conventions lens works in its copy, which drain discards.
          ...(lens === "conventions"
            ? {
                commits: [
                  {
                    message: "test: try the ledger",
                    files: { "lens-commit.txt": "Committed by a lens.\n" },
                  },
                ],
                uncommitted: { "lens-scratch.txt": "Left by a lens.\n" },
              }
            : {}),
          stream: [
            {
              text: `Reviewed.\n\n<lens-result>\n${JSON.stringify({ findings: LENS_FINDINGS[lens], earlier: [] })}\n</lens-result>`,
            },
          ],
          result: {
            num_turns: 4,
            modelUsage: { [MODEL]: LENS_USAGE },
            model_usage_since_last_result: { [MODEL]: LENS_USAGE },
          },
        })),
        // The review round after the polish: each lens's second call.
        ...Object.entries(RE_REVIEWING).map(([lens, { session, earlier }]) => ({
          promptContains: lensText(lens),
          matchesBefore: 1,
          sessionId: session,
          stream: [
            {
              text: `Reviewed again.\n\n<lens-result>\n${JSON.stringify({ findings: [], earlier })}\n</lens-result>`,
            },
          ],
          result: {
            num_turns: 4,
            modelUsage: { [MODEL]: LENS_USAGE },
            model_usage_since_last_result: { [MODEL]: LENS_USAGE },
          },
        })),
        {
          promptContains: [IMPLEMENTER_TEXT, REPORT_TEXT],
          stream: [
            {
              text: result({
                outcome: "needs-human",
                question: "Which currency should totals use?",
                criteria: [],
                summary: "Stopped before summing.",
              }),
            },
          ],
          result: {
            num_turns: 5,
            modelUsage: { [MODEL]: REPORT_USAGE },
            model_usage_since_last_result: { [MODEL]: REPORT_USAGE },
          },
        },
        // The feature review, after the last story.
        ...REVIEWING.map((lens) => ({
          promptContains: featureLensText(lens),
          sessionId: FEATURE_LENS_SESSIONS[lens],
          stream: [
            {
              text: `Reviewed the feature.\n\n<lens-result>\n${JSON.stringify({ findings: FEATURE_LENS_FINDINGS[lens], earlier: [] })}\n</lens-result>`,
            },
          ],
          result: {
            num_turns: 4,
            modelUsage: { [MODEL]: LENS_USAGE },
            model_usage_since_last_result: { [MODEL]: LENS_USAGE },
          },
        })),
        {
          promptContains: FEATURE_POLISHER_TEXT,
          commits: [
            {
              message: "feat(ledger): count tokens",
              files: { "reviewed.txt": "Counted each call's tokens.\n" },
            },
          ],
          sessionId: FEATURE_POLISHER_SESSION,
          stream: [
            {
              text: `Polished the feature.\n\n<polisher-result>\n${JSON.stringify({ dispositions: FEATURE_DISPOSITIONS, subject: FEATURE_REVIEW_SUBJECT })}\n</polisher-result>`,
            },
          ],
          result: {
            num_turns: 6,
            modelUsage: { [MODEL]: POLISHER_USAGE },
            model_usage_since_last_result: { [MODEL]: POLISHER_USAGE },
          },
        },
      ],
    });
    const root = await tempFolder("drain-root-");

    const run = await runNode(repo.path, DRAIN_CLI, [
      root,
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    // The drain's folder is named for the time it started.
    const runs = path.join(repo.path, ".sandcastle-drain", "runs");
    const drains = (await readdir(runs)).filter(
      (name) => name !== "story-runs",
    );
    expect(drains).toEqual([
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{6}Z$/u),
    ]);
    // The lenses' agent calls end in any order.
    expect(sortedRuns(drainLines(run.stdout), / lens's agent call: /u)).toEqual(
      [
        "Accounting: 3 ready stories, in drain order, on feature/accounting, cut from main",
        "  ledger  Record every agent call",
        "  report  Sum up a drain",
        "  total   Total each story's tokens",
        "ledger: started on story/accounting/ledger",
        "ledger: setup passed, <time>",
        "ledger: implementer started (claude-opus-5-5, effort xhigh)",
        "ledger: implementer's agent call: <time>, 483,503 tokens, ~$2.50",
        "ledger: implementer returned no valid result, retry 1 of 2",
        "ledger: implementer's agent call: <time>, 57,660 tokens, ~$0.25",
        "ledger: implementer returned done, with 1 commit",
        "ledger: full check fixed failed (exit 1), <time>",
        "ledger: fixer started (claude-opus-5-5, effort high), run 1 of 5",
        "ledger: fixer's agent call: <time>, 142,580 tokens, ~$0.90",
        "ledger: fixer finished, with 1 commit",
        "ledger: full check fixed passed, <time>",
        "ledger: review round 1: completeness, conventions and security (ui-ux doesn't apply: no changed file matches ui)",
        "ledger: completeness lens started (claude-opus-5-5, effort high)",
        "ledger: conventions lens started (claude-opus-5-5, effort high)",
        "ledger: security lens started (claude-opus-5-5, effort max)",
        "ledger: completeness lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "ledger: conventions lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "ledger: security lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "ledger: completeness lens returned 2 findings",
        "ledger: conventions lens returned 3 findings",
        "ledger: security lens returned 2 findings",
        "ledger: review round 1: 2 findings for the polisher, 3 deferred, 2 dropped",
        "ledger: polisher started (claude-opus-5-5, effort high)",
        "ledger: polisher's agent call: <time>, 96,000 tokens, ~$0.75",
        "ledger: polisher fixed 1 finding and declined 1, with 1 commit",
        "ledger: full check fixed passed, <time>",
        "ledger: review round 2: conventions and security (completeness doesn't re-run: none of its findings went to the polisher; ui-ux doesn't re-run: none of its findings went to the polisher)",
        "ledger: conventions lens started (claude-opus-5-5, effort high)",
        "ledger: security lens started (claude-opus-5-5, effort max)",
        "ledger: conventions lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "ledger: security lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "ledger: conventions lens returned no findings",
        "ledger: security lens returned no findings",
        "ledger: review round 2: 0 findings for the polisher, 0 deferred, 0 dropped",
        "ledger: drained",
        "report: started on story/accounting/report",
        "report: setup passed, <time>",
        "report: implementer started (claude-opus-5-5, effort xhigh)",
        "report: implementer's agent call: <time>, 251,984 tokens, ~$1.75",
        "report: implementer returned needs-human",
        "report: needs a human: the implementer asks: Which currency should totals use? (see story/accounting/report)",
        "total: skipped: it depends on report, which needs a human",
        "feature review: started on feature-review/accounting",
        "feature review: review round 1: completeness, conventions and security (ui-ux isn't part of the feature review)",
        "feature review: completeness lens started (claude-opus-5-5, effort high)",
        "feature review: conventions lens started (claude-opus-5-5, effort high)",
        "feature review: security lens started (claude-opus-5-5, effort max)",
        "feature review: completeness lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "feature review: conventions lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "feature review: security lens's agent call: <time>, 108,800 tokens, ~$0.50",
        "feature review: completeness lens returned 1 finding",
        "feature review: conventions lens returned 1 finding",
        "feature review: security lens returned 1 finding",
        "feature review: review round 1: 2 findings for the polisher, 1 deferred, 0 dropped",
        // Setup runs for the polisher and the fix loop, not for the lenses.
        "feature review: setup passed, <time>",
        "feature review: polisher started (claude-opus-5-5, effort high)",
        "feature review: polisher's agent call: <time>, 96,000 tokens, ~$0.75",
        "feature review: polisher fixed 1 finding and declined 1, with 1 commit",
        "feature review: full check fixed passed, <time>",
        "feature review: landed on feature/accounting",
        "Accounting: 1 drained, 1 needs a human, 1 skipped, on feature/accounting",
        `Drain summary: ${summaryPath(drains[0])}`,
      ],
    );
    // The drained story landed on the feature branch as one squash commit on
    // main, with the tree of its story branch, the implementer's subject and
    // summary, and a trailer that names the story. The feature review's
    // polish landed on it as one more.
    expect(
      (await repo.git("rev-list", "main..feature/accounting")).split("\n"),
    ).toHaveLength(2);
    const landed = await repo.git("rev-parse", "feature/accounting~1");
    expect(await repo.git("rev-parse", "feature/accounting~1^@")).toBe(
      await repo.git("rev-parse", "main"),
    );
    expect(await repo.git("rev-parse", "feature/accounting~1^{tree}")).toBe(
      await repo.git("rev-parse", "story/accounting/ledger^{tree}"),
    );
    expect(
      await repo.git("log", "-1", "--format=%s%x00%b", "feature/accounting~1"),
    ).toBe(`${LEDGER_SUBJECT}\0${LEDGER_SUMMARY}\n\nDrain-Story: ledger`);
    // The feature review's commit has the tree of the feature review branch,
    // the polisher's subject, a line for the finding it fixed, and a trailer
    // that names the feature.
    expect(await repo.git("rev-parse", "feature/accounting^@")).toBe(landed);
    expect(await repo.git("rev-parse", "feature/accounting^{tree}")).toBe(
      await repo.git("rev-parse", "feature-review/accounting^{tree}"),
    );
    expect(
      await repo.git("log", "-1", "--format=%s%x00%b", "feature/accounting"),
    ).toBe(
      `${FEATURE_REVIEW_SUBJECT}\0- ${FEATURE_LENS_FINDINGS.completeness[0].summary}\n\nDrain-Feature-Review: accounting`,
    );
    expect(await repo.git("show", "feature/accounting:reviewed.txt")).toBe(
      "Counted each call's tokens.",
    );
    expect(await repo.git("show", "feature/accounting:notes.txt")).toBe(
      "Written on Windows.\r\nWith CRLF.",
    );
    // An edit to a file stored with CRLF kept its CRs.
    expect(await repo.git("show", "feature/accounting:totals.csv")).toBe(
      "story,tokens\r\nledger,120",
    );
    // The fixer's commit, which made the full check pass, landed too, and
    // so did the polisher's.
    expect(await repo.git("show", "feature/accounting:fixed.txt")).toBe(
      "Fixed.",
    );
    expect(await repo.git("show", "feature/accounting:polished.txt")).toBe(
      "Quoted each story's id.",
    );
    // No lens's commit or file reached the story or the feature.
    expect(
      await repo.git(
        "ls-tree",
        "--name-only",
        "feature/accounting",
        "lens-commit.txt",
        "lens-scratch.txt",
      ),
    ).toBe("");
    // The story branch has the implementer's commit, then the fixer's, then
    // the polisher's.
    expect(
      await repo.git("log", "--format=%s", "main..story/accounting/ledger"),
    ).toBe(
      [
        "fix(ledger): quote each story's id",
        "fix(ledger): add fixed.txt",
        "feat(ledger): record every agent call",
      ].join("\n"),
    );
    expect(await repo.git("show", "story/accounting/ledger:ledger.txt")).toBe(
      "one line per agent call",
    );
    // Host git kept the CRs of the patch sandcastle applied.
    expect(await repo.git("show", "story/accounting/ledger:notes.txt")).toBe(
      "Written on Windows.\r\nWith CRLF.",
    );
    // The next story started from the story drained before it.
    expect(await repo.git("rev-parse", "story/accounting/report")).toBe(landed);

    // The lenses run at once, so each invocation is found by its prompt.
    const invocations = await stub.invocations();
    expect(invocations).toHaveLength(14);
    const invocationWith = (...texts: string[]) => {
      const found = invocations.find(({ prompt }) =>
        texts.every((text) => prompt.includes(text)),
      );
      if (found === undefined) {
        throw new Error(`No prompt holds ${texts.join(", ")}.`);
      }
      return found;
    };
    // The implementer's prompt lists the fast checks, and the fixer's holds
    // the full check's failing run.
    expect(invocationWith(IMPLEMENTER_TEXT, LEDGER_TEXT).prompt).toContain(
      "- `ledger`: `test -f ledger.txt`",
    );
    expect(invocationWith(FIXER_TEXT).prompt).toContain(
      "FAIL fixed.txt is missing",
    );
    expect(invocationWith(IMPLEMENTER_TEXT, REPORT_TEXT).prompt).toContain(
      LEDGER_SUMMARY,
    );
    // The result retry resumed the session of the ledger's first agent call.
    expect(flagValue(invocationWith(RETRY_TEXT).args, "--resume")).toBe(
      LEDGER_SESSION,
    );
    // Each lens ran in its lens copy, with the editing tools taken away, and
    // its prompt held the story, its changes and the full check's run.
    for (const lens of REVIEWING) {
      const { cwd, args, prompt } = invocationWith(lensText(lens));
      expect({
        cwd,
        disallowed: flagValue(args, "--disallowedTools"),
        criterion: prompt.includes("- It works."),
        change: prompt.includes("+one line per agent call"),
        check: prompt.includes('<check name="fixed">'),
      }).toEqual({
        cwd: path.join(root, "s", "ledger", "lenses", lens),
        disallowed: "Edit,Write,NotebookEdit",
        criterion: true,
        change: true,
        check: true,
      });
    }
    // The review round after the polish ran conventions and security again,
    // each in its lens copy, in a new session, with its editing tools taken
    // away. Each was told the files changed since the commit the first round
    // reviewed, and its finding that went to the polisher, with what the
    // polisher did with it.
    const toldAgain = (lens: string) => {
      const [, again] = invocations.filter(({ prompt }) =>
        prompt.includes(lensText(lens)),
      );
      if (again === undefined) {
        throw new Error(`The ${lens} lens didn't run again.`);
      }
      return again;
    };
    const reReviewed = Object.keys(RE_REVIEWING).map((lens) => {
      const { cwd, args, prompt } = toldAgain(lens);
      return {
        cwd,
        resumed: flagValue(args, "--resume"),
        disallowed: flagValue(args, "--disallowedTools"),
        reviewed: /which reviewed commit `([0-9a-f]{40})`/u.exec(prompt)?.[1],
        files: prompt.match(/^- `[^`]+`: (?:\+\d+ -\d+|binary)$/gmu),
        change: prompt.includes("+Quoted each story's id."),
        // Round 1 reviewed ledger.txt's line, so its diff isn't given again.
        reviewedChange: prompt.includes("+one line per agent call"),
        earlier: ["conventions-3", "security-2"].filter((id) =>
          prompt.includes(`<finding id="${id}">`),
        ),
        polisher: DISPOSITIONS.filter(({ outcome, reason }) =>
          prompt.includes(`The polisher ${outcome} it: ${reason}`),
        ).map(({ findingId }) => findingId),
      };
    });
    const commit: unknown = expect.stringMatching(/^[0-9a-f]{40}$/u);
    expect(reReviewed).toEqual(
      Object.entries(RE_REVIEWING).map(([lens, { earlier }]) => ({
        cwd: path.join(root, "s", "ledger", "lenses", lens),
        resumed: undefined,
        disallowed: "Edit,Write,NotebookEdit",
        reviewed: commit,
        files: ["- `polished.txt`: +1 -0"],
        change: true,
        reviewedChange: false,
        earlier: earlier.map(({ id }) => id),
        polisher: earlier.map(({ id }) => id),
      })),
    );
    // The polisher ran in the story's clone, with every tool, and its prompt
    // held the story, both findings routed to it, the changes and the fast
    // check.
    const polisher = invocationWith(POLISHER_TEXT);
    expect({
      cwd: polisher.cwd,
      disallowed: flagValue(polisher.args, "--disallowedTools"),
      criterion: polisher.prompt.includes("- It works."),
      findings: ["conventions-3", "security-2"].map((id) =>
        polisher.prompt.includes(`<finding id="${id}">`),
      ),
      change: polisher.prompt.includes("+one line per agent call"),
      fastCheck: polisher.prompt.includes("- `ledger`: `test -f ledger.txt`"),
    }).toEqual({
      cwd: path.join(root, "s", "ledger", "repo"),
      disallowed: undefined,
      criterion: true,
      findings: [true, true],
      change: true,
      fastCheck: true,
    });
    // The feature review's lenses each ran in a lens copy in the feature
    // review's sandbox, with the editing tools taken away. Each prompt held
    // the feature's description, its changes since main and the full check's
    // run of the last story drained, and no story.
    for (const lens of REVIEWING) {
      const { cwd, args, prompt } = invocationWith(featureLensText(lens));
      expect({
        cwd,
        disallowed: flagValue(args, "--disallowedTools"),
        description: prompt.includes("Keep count of tokens."),
        story: prompt.includes("<story>"),
        change: prompt.includes("+one line per agent call"),
        check: prompt.includes('<check name="fixed">'),
      }).toEqual({
        cwd: path.join(root, "s", "_feature-review", "lenses", lens),
        disallowed: "Edit,Write,NotebookEdit",
        description: true,
        story: false,
        change: true,
        check: true,
      });
    }
    // Its polisher ran in its sandbox's clone, with every tool, and its
    // prompt held the feature's description and both findings routed to it.
    const featurePolisher = invocationWith(FEATURE_POLISHER_TEXT);
    expect({
      cwd: featurePolisher.cwd,
      disallowed: flagValue(featurePolisher.args, "--disallowedTools"),
      description: featurePolisher.prompt.includes("Keep count of tokens."),
      findings: ["completeness-1", "security-1"].map((id) =>
        featurePolisher.prompt.includes(`<finding id="${id}">`),
      ),
    }).toEqual({
      cwd: path.join(root, "s", "_feature-review", "repo"),
      disallowed: undefined,
      description: true,
      findings: [true, true],
    });
    // Every implementer's agent call, the result retry's included, ran with
    // the implementer's settings: config.yaml's over the defaults. The fixer
    // and the polisher ran with their defaults.
    const hooks = {
      PreCompact: [{ hooks: [{ type: "command", command: PRE_COMPACT_HOOK }] }],
    };
    const implementerSettings = {
      model: "claude-opus-5-5",
      effort: "xhigh",
      maxTurns: "150",
      maxBudgetUsd: undefined,
      settings: { autoCompactWindow: 300_000, hooks },
    };
    const fixerSettings = {
      model: "claude-opus-5-5",
      effort: "high",
      maxTurns: undefined,
      maxBudgetUsd: undefined,
      settings: { autoCompactWindow: 200_000, hooks },
    };
    const lensSettings = (effort: string) => ({ ...fixerSettings, effort });
    expect({
      implementer: stepFlags(
        invocationWith(IMPLEMENTER_TEXT, LEDGER_TEXT).args,
      ),
      retry: stepFlags(invocationWith(RETRY_TEXT).args),
      fixer: stepFlags(invocationWith(FIXER_TEXT).args),
      completeness: stepFlags(invocationWith(lensText("completeness")).args),
      conventions: stepFlags(invocationWith(lensText("conventions")).args),
      security: stepFlags(invocationWith(lensText("security")).args),
      conventionsAgain: stepFlags(toldAgain("conventions").args),
      securityAgain: stepFlags(toldAgain("security").args),
      polisher: stepFlags(polisher.args),
      report: stepFlags(invocationWith(IMPLEMENTER_TEXT, REPORT_TEXT).args),
      featureCompleteness: stepFlags(
        invocationWith(featureLensText("completeness")).args,
      ),
      featureConventions: stepFlags(
        invocationWith(featureLensText("conventions")).args,
      ),
      featureSecurity: stepFlags(
        invocationWith(featureLensText("security")).args,
      ),
      featurePolisher: stepFlags(featurePolisher.args),
    }).toEqual({
      implementer: implementerSettings,
      retry: implementerSettings,
      fixer: fixerSettings,
      completeness: lensSettings("high"),
      conventions: lensSettings("high"),
      security: lensSettings("max"),
      conventionsAgain: lensSettings("high"),
      securityAgain: lensSettings("max"),
      polisher: fixerSettings,
      report: implementerSettings,
      featureCompleteness: lensSettings("high"),
      featureConventions: lensSettings("high"),
      featureSecurity: lensSettings("max"),
      featurePolisher: fixerSettings,
    });

    // The story run's logs hold what the implementer left uncommitted, in
    // the drain's folder. Beside it is the story runs' state.
    const leftovers = await readFile(
      path.join(
        runs,
        drains[0] ?? "",
        "ledger",
        "1-implementer.uncommitted.patch",
      ),
      "utf8",
    );
    // It holds no file the setup wrote, which .gitignore leaves out.
    expect(leftovers.match(/^diff --git .*$/gmu)).toEqual([
      "diff --git a/scratch.txt b/scratch.txt",
    ]);
    expect(leftovers).toContain("+Scratch work.");
    // The conventions lens's commit and file are in its patch.
    const lensLeftovers = await readFile(
      path.join(
        runs,
        drains[0] ?? "",
        "ledger",
        "7-conventions.leftovers.patch",
      ),
      "utf8",
    );
    expect(lensLeftovers.match(/^diff --git .*$/gmu)).toEqual([
      "diff --git a/lens-commit.txt b/lens-commit.txt",
      "diff --git a/lens-scratch.txt b/lens-scratch.txt",
    ]);

    // The drain's ledger holds a line for each agent call the stub answered,
    // with the stub's tokens, and each line points to its call's transcript,
    // and to the patch of what it left behind, if it left anything. Between
    // them are a line for each run of the full check, which points to its
    // output.
    const anyTime: unknown = expect.stringMatching(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u,
    );
    const anyDuration: unknown = expect.any(Number);
    const each = {
      kind: "agent-call",
      drain: drains[0],
      feature: "accounting",
      step: "implementer",
      model: MODEL,
      effort: "xhigh",
      label: "",
      startedAt: anyTime,
      durationMs: anyDuration,
      costBasis: "list",
      compactions: 0,
      terminalReason: "completed",
      leftovers: null,
    };
    const checkRun = {
      kind: "check-run",
      drain: drains[0],
      feature: "accounting",
      story: "ledger",
      check: "fixed",
      tier: "full",
      label: "",
      startedAt: anyTime,
      durationMs: anyDuration,
    };
    const lensLine = {
      ...each,
      story: "ledger",
      effort: "high",
      tokens: {
        input: 512,
        output: 4_096,
        cacheRead: 96_000,
        cacheWrite: 8_192,
      },
      costUsd: 0.5,
      turns: 4,
      outcome: "returned",
    };
    const lines = await ledgerLines(runs);
    // The lenses' lines come in the order their agent calls ended.
    const byTranscript = (round: unknown[]) =>
      round.toSorted((a, b) =>
        pathOf(a, "transcript").localeCompare(pathOf(b, "transcript")),
      );
    expect([
      ...lines.slice(0, 5),
      ...byTranscript(lines.slice(5, 8)),
      ...lines.slice(8, 10),
      ...byTranscript(lines.slice(10, 12)),
      ...lines.slice(12, 13),
      ...byTranscript(lines.slice(13, 16)),
      ...lines.slice(16),
    ]).toEqual([
      {
        ...each,
        story: "ledger",
        tokens: {
          input: 1_204,
          output: 18_311,
          cacheRead: 402_118,
          cacheWrite: 61_870,
        },
        costUsd: 2.5,
        turns: 9,
        outcome: "no-result",
        transcript: "ledger/1-implementer.transcript.jsonl",
        leftovers: "ledger/1-implementer.uncommitted.patch",
      },
      {
        ...each,
        story: "ledger",
        tokens: {
          input: 310,
          output: 1_250,
          cacheRead: 52_000,
          cacheWrite: 4_100,
        },
        costUsd: 0.25,
        turns: 2,
        outcome: "returned",
        transcript: "ledger/2-implementer.transcript.jsonl",
      },
      {
        ...checkRun,
        outcome: "failed",
        exitCode: 1,
        fingerprint: ["FAIL fixed.txt is missing"],
        output: "ledger/3-full-fixed.log",
      },
      {
        ...each,
        story: "ledger",
        step: "fixer",
        effort: "high",
        tokens: {
          input: 820,
          output: 6_400,
          cacheRead: 120_000,
          cacheWrite: 15_360,
        },
        costUsd: 0.9,
        turns: 3,
        outcome: "returned",
        transcript: "ledger/4-fixer.transcript.jsonl",
      },
      {
        ...checkRun,
        outcome: "passed",
        exitCode: 0,
        fingerprint: null,
        output: "ledger/5-full-fixed.log",
      },
      {
        ...lensLine,
        step: "completeness",
        transcript: "ledger/6-completeness.transcript.jsonl",
      },
      {
        ...lensLine,
        step: "conventions",
        transcript: "ledger/7-conventions.transcript.jsonl",
        leftovers: "ledger/7-conventions.leftovers.patch",
      },
      {
        ...lensLine,
        step: "security",
        effort: "max",
        transcript: "ledger/8-security.transcript.jsonl",
      },
      {
        ...each,
        story: "ledger",
        step: "polisher",
        effort: "high",
        tokens: {
          input: 640,
          output: 5_120,
          cacheRead: 80_000,
          cacheWrite: 10_240,
        },
        costUsd: 0.75,
        turns: 6,
        outcome: "returned",
        transcript: "ledger/9-polisher.transcript.jsonl",
      },
      {
        ...checkRun,
        outcome: "passed",
        exitCode: 0,
        fingerprint: null,
        output: "ledger/10-full-fixed.log",
      },
      {
        ...lensLine,
        step: "conventions",
        transcript: "ledger/11-conventions.transcript.jsonl",
      },
      {
        ...lensLine,
        step: "security",
        effort: "max",
        transcript: "ledger/12-security.transcript.jsonl",
      },
      {
        ...each,
        story: "report",
        tokens: {
          input: 2_048,
          output: 9_216,
          cacheRead: 210_000,
          cacheWrite: 30_720,
        },
        costUsd: 1.75,
        turns: 5,
        outcome: "returned",
        transcript: "report/1-implementer.transcript.jsonl",
      },
      // The feature review's lines name no story.
      ...REVIEWING.map((lens, index) => ({
        ...lensLine,
        story: null,
        step: lens,
        ...(lens === "security" ? { effort: "max" } : {}),
        transcript: `_feature-review/${index + 1}-${lens}.transcript.jsonl`,
      })),
      {
        ...each,
        story: null,
        step: "polisher",
        effort: "high",
        tokens: {
          input: 640,
          output: 5_120,
          cacheRead: 80_000,
          cacheWrite: 10_240,
        },
        costUsd: 0.75,
        turns: 6,
        outcome: "returned",
        transcript: "_feature-review/4-polisher.transcript.jsonl",
      },
      {
        ...checkRun,
        story: null,
        outcome: "passed",
        exitCode: 0,
        fingerprint: null,
        output: "_feature-review/5-full-fixed.log",
      },
    ]);
    const drainFile = (file: string) =>
      readFile(path.join(runs, drains[0] ?? "", ...file.split("/")), "utf8");
    for (const [line, turns] of [
      [lines[0], 9],
      [lines[1], 2],
      [lines[3], 3],
      [lines[5], 4],
      [lines[6], 4],
      [lines[7], 4],
      [lines[8], 6],
      [lines[10], 4],
      [lines[11], 4],
      [lines[12], 5],
      [lines[13], 4],
      [lines[14], 4],
      [lines[15], 4],
      [lines[16], 6],
    ] as const) {
      const transcript = await drainFile(pathOf(line, "transcript"));
      const last: unknown = JSON.parse(
        transcript.trimEnd().split("\n").at(-1) ?? "",
      );
      expect(last).toMatchObject({ type: "result", num_turns: turns });
    }
    expect(await drainFile(pathOf(lines[2], "output"))).toBe(
      "FAIL fixed.txt is missing\n",
    );
    expect(await drainFile(pathOf(lines[4], "output"))).toBe("");
    expect(await drainFile(pathOf(lines[9], "output"))).toBe("");
    expect(await drainFile(pathOf(lines[17], "output"))).toBe("");
    expect(
      await repo.git(
        "ls-tree",
        "--name-only",
        "feature/accounting",
        "scratch.txt",
      ),
    ).toBe("");

    // The drain summary, beside the ledger, says what became of each story
    // and of the feature review, lists the findings they left for a person,
    // and links each agent call's transcript in the drain's folder.
    const summary = await drainFile("summary.md");
    expect(sectionOf(summary, "Stories")).toEqual([
      "| Story | Title | Outcome |",
      "| --- | --- | --- |",
      "| `ledger` | Record every agent call | drained |",
      "| `report` | Sum up a drain | needs a human: the implementer asks: Which currency should totals use? (see `story/accounting/report`) |",
      "| `total` | Total each story's tokens | skipped: it depends on report, which needs a human |",
      "",
      "Feature review: landed on `feature/accounting`.",
    ]);
    // The story's deferred findings, and the one its polisher declined,
    // which its lens reported unresolved in round 2, then the feature
    // review's.
    expect(sectionOf(summary, "Left for a person")).toEqual([
      "### ledger: Record every agent call",
      "",
      "- Deferred `completeness-1`, design, in `README.md:1`: The README doesn't say where the ledger is.",
      "",
      "  Quoted from code:",
      "",
      "  ```",
      "  # Scratch repo",
      "  ```",
      "",
      "  Suggested fix: Name ledger.txt in the README.",
      "",
      "- Deferred `conventions-1`, performance, in `totals.csv`: totals.csv is written whole for each story.",
      "",
      "  Quoted from code:",
      "",
      "  ```",
      "  ledger,120",
      "  ```",
      "",
      "  Suggested fix: Append a row instead.",
      "",
      "- Deferred `security-1`, accessibility, in `ledger.txt`: The ledger has no header row for a screen reader.",
      "",
      "  Quoted from code:",
      "",
      "  ```",
      "  one line per agent call",
      "  ```",
      "",
      "- Declined `conventions-3`, convention, in `ledger.txt:1`: ledger.txt's line has no full stop, as the repo's lines do.",
      "",
      "  The polisher's reason: The line's text is the story's own, so a full stop would change it.",
      "",
      "  Quoted from code:",
      "",
      "  ```",
      "  one line per agent call",
      "  ```",
      "",
      "  Suggested fix: End the line with a full stop.",
      "",
      "### Feature review",
      "",
      "- Deferred `conventions-1`, design, in `README.md:1`: The README doesn't say how drain keeps count.",
      "",
      "  Quoted from code:",
      "",
      "  ```",
      "  # Scratch repo",
      "  ```",
      "",
      "  Suggested fix: Say in the README where the ledger is.",
      "",
      "- Declined `security-1`, convention, in `totals.csv:1`: totals.csv's header names no unit.",
      "",
      "  The polisher's reason: The header is the story's own, so it stays as it is.",
      "",
      "  Quoted from code:",
      "",
      "  ```",
      "  story,tokens",
      "  ```",
      "",
      "  Suggested fix: Name the unit in the header.",
    ]);
    const links = Array.from(
      summary.matchAll(/\]\(<([^>]+)>\)/gu),
      ([, target]) => target ?? "",
    );
    expect(links.toSorted()).toEqual(
      lines
        .filter((line) => kindOf(line) === "agent-call")
        .map((line) => pathOf(line, "transcript"))
        .toSorted(),
    );
    for (const link of links) {
      expect(await drainFile(link)).toContain('"type":"result"');
    }
    // Its times vary, but its tokens add up to the ledger's.
    const wholeDrain = summary.split("\n");
    const totalRow =
      wholeDrain[wholeDrain.indexOf("### The whole drain") + 4] ?? "";
    expect(Number(totalRow.split("|")[3]?.replaceAll(/\D/gu, ""))).toBe(
      lines.reduce((sum: number, line) => sum + tokensOf(line), 0),
    );

    // Each story that ran has its story run's state, with its steps and how
    // it ended, in files with LF line ends. The skipped story has none, and
    // nor has the feature review.
    const states = await storyRunFiles(runs);
    expect(Object.keys(states)).toEqual([
      "accounting/ledger/1.json",
      "accounting/report/1.json",
    ]);
    expect(Object.values(states).join("")).not.toContain("\r");
    const ledgerResult = {
      outcome: { kind: "done" },
      criteria: [
        {
          criterion: "It works.",
          met: true,
          evidence: "ledger.txt has a line.",
        },
      ],
      summary: LEDGER_SUMMARY,
      subject: LEDGER_SUBJECT,
    };
    // Each finding as the story run's state holds it, with drain's id.
    const savedOf = (lens: (typeof REVIEWING)[number]): unknown[] =>
      LENS_FINDINGS[lens].map((finding, index) => ({
        id: `${lens}-${index + 1}`,
        lens,
        category: finding.category,
        summary: finding.summary,
        file: finding.file,
        lines: "lines" in finding ? finding.lines : null,
        evidence: finding.evidence,
        suggestedFix: "suggestedFix" in finding ? finding.suggestedFix : "",
      }));
    const anyCommit: unknown = expect.stringMatching(/^[0-9a-f]{40}$/u);
    expect(JSON.parse(states["accounting/ledger/1.json"] ?? "")).toEqual({
      feature: "accounting",
      story: "ledger",
      number: 1,
      storyBranch: "story/accounting/ledger",
      steps: [
        {
          step: "implementer",
          // The result retry's, which resumed the first call's.
          session: LEDGER_SESSION,
          outcome: { kind: "returned", result: ledgerResult, commits: 1 },
        },
        {
          step: "full-checks",
          round: 0,
          checks: [
            { check: "fixed", outcome: { kind: "failed", exitCode: 1 } },
          ],
          fingerprint: [
            {
              check: "fixed",
              exitCode: 1,
              failures: ["FAIL fixed.txt is missing"],
            },
          ],
        },
        {
          step: "fixer",
          round: 1,
          session: FIXER_SESSION,
          outcome: { kind: "returned", result: null, commits: 1 },
        },
        {
          step: "full-checks",
          round: 1,
          checks: [{ check: "fixed", outcome: { kind: "passed" } }],
          fingerprint: null,
        },
        {
          step: "review-round",
          round: 1,
          // The story branch's tip before the polisher's commit.
          head: await repo.git("rev-parse", "story/accounting/ledger~1"),
          // The clone's ids differ from the host's, since sandcastle brings
          // commits home with git am. This is the commit the next round told
          // its lenses this one reviewed.
          sandboxHead: reReviewed[0]?.reviewed,
          lenses: REVIEWING.map((lens) => ({
            lens,
            session: LENS_SESSIONS[lens],
            outcome: {
              kind: "returned",
              result: { findings: savedOf(lens), earlier: [] },
              commits: 0,
            },
          })),
          polisher: [savedOf("conventions")[2], savedOf("security")[1]],
          deferred: [
            savedOf("completeness")[0],
            savedOf("conventions")[0],
            savedOf("security")[0],
          ],
          dropped: [
            { finding: savedOf("completeness")[1], because: "suggestion" },
            { finding: savedOf("conventions")[1], because: "no-evidence" },
          ],
          reopened: [],
        },
        {
          step: "polisher",
          round: 1,
          session: POLISHER_SESSION,
          outcome: {
            kind: "returned",
            // It proposed no subject: only the feature review's polisher's
            // commit uses one.
            result: { dispositions: DISPOSITIONS, subject: null },
            commits: 1,
          },
          // The finding it declined, whole, with its reason.
          declined: [
            {
              finding: savedOf("conventions")[2],
              reason: DISPOSITIONS[0].reason,
            },
          ],
        },
        {
          // The fix loop after the polish counts its rounds from 0 again.
          step: "full-checks",
          round: 0,
          checks: [{ check: "fixed", outcome: { kind: "passed" } }],
          fingerprint: null,
        },
        {
          // The review round after the polish, which found nothing new.
          step: "review-round",
          round: 2,
          // The story branch's tip: the polisher's commit.
          head: await repo.git("rev-parse", "story/accounting/ledger"),
          sandboxHead: anyCommit,
          lenses: Object.entries(RE_REVIEWING).map(
            ([lens, { session, earlier }]) => ({
              lens,
              session,
              outcome: {
                kind: "returned",
                result: { findings: [], earlier },
                commits: 0,
              },
            }),
          ),
          polisher: [],
          deferred: [],
          dropped: [],
          reopened: [],
        },
      ],
      outcome: {
        kind: "drained",
        summary: LEDGER_SUMMARY,
        subject: LEDGER_SUBJECT,
      },
    });
    // Round 2's lens copies were cut from the sandbox's commit after the
    // polish, not round 1's.
    const sandboxHeads = (states["accounting/ledger/1.json"] ?? "").match(
      /"sandboxHead": "[0-9a-f]{40}"/gu,
    );
    expect(new Set(sandboxHeads).size).toBe(2);
    const anySession: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/u);
    expect(JSON.parse(states["accounting/report/1.json"] ?? "")).toEqual({
      feature: "accounting",
      story: "report",
      number: 1,
      storyBranch: "story/accounting/report",
      steps: [
        {
          step: "implementer",
          session: anySession,
          outcome: {
            kind: "returned",
            result: {
              outcome: {
                kind: "needs-human",
                question: "Which currency should totals use?",
              },
              criteria: [],
              summary: "Stopped before summing.",
              subject: null,
            },
            commits: 0,
          },
        },
      ],
      outcome: {
        kind: "needs-human",
        reason: "the implementer asks: Which currency should totals use?",
      },
    });

    // In each review round, drain added the lens copies before any lens ran,
    // and removed them once every lens had ended.
    const commands = (await readFile(path.join(root, "exec.log"), "utf8"))
      .trimEnd()
      .split("\n")
      .map((line): unknown => JSON.parse(line))
      .map(String);
    expect(
      commands.flatMap((command) => {
        if (command.startsWith("git worktree add ")) return ["add"];
        if (command.startsWith(`${AGENT_CALL_MARKER}\ncd `)) return ["lens"];
        if (command.startsWith("git worktree remove ")) return ["remove"];
        return command === "git worktree prune" ? ["prune"] : [];
      }),
    ).toEqual([
      ...REVIEWING.map(() => "add"),
      ...REVIEWING.map(() => "lens"),
      ...REVIEWING.map(() => "remove"),
      "prune",
      // Again for the review round after the polish.
      ...Object.keys(RE_REVIEWING).map(() => "add"),
      ...Object.keys(RE_REVIEWING).map(() => "lens"),
      ...Object.keys(RE_REVIEWING).map(() => "remove"),
      "prune",
      // And for the feature review's round.
      ...REVIEWING.map(() => "add"),
      ...REVIEWING.map(() => "lens"),
      ...REVIEWING.map(() => "remove"),
      "prune",
    ]);

    expect(await excluded(repo)).toContain(".sandcastle/");
    expect(await excluded(repo)).toContain(".sandcastle-drain/runs/");
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain(
      ".sandcastle",
    );
    // drain pushed nothing, and left main and the person's checkout alone.
    expect(await untouched(repo)).toEqual(before);

    // In the story files, drain changed only the statuses and added a dated
    // drain note to each story that ran. The skipped story is as it was.
    expect(await undated(storyFiles(repo))).toEqual({
      "01-ledger.md":
        `${stories["01-ledger.md"].replace("status: ready", "status: drained")}\n` +
        "## Drain notes\n\n" +
        "- <date> UTC: Drained onto feature/accounting.\n",
      "02-report.md":
        `${stories["02-report.md"].replace("status: ready", "status: needs-human")}\n` +
        "## Drain notes\n\n" +
        "- <date> UTC: Needs a human: the implementer asks: Which currency should totals use? (see story/accounting/report)\n",
      "03-total.md": stories["03-total.md"],
    });

    // A second drain drains nothing new: the total still waits on the report,
    // and with no story drained, it reviews no feature.
    const featureTip = await repo.git("rev-parse", "feature/accounting");
    const storyBranches = await repo.git(
      "branch",
      "--list",
      "story/*",
      "feature-review/*",
    );
    const filesAfterFirst = await storyFiles(repo);
    const calls = invocations.length;

    const again = await runNode(repo.path, DRAIN_CLI, [
      root,
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect({ exitCode: again.exitCode, stderr: again.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    // It has a drain folder of its own, for its drain summary.
    const secondDrains = (await readdir(runs)).filter(
      (name) => name !== "story-runs" && !drains.includes(name),
    );
    expect(secondDrains).toEqual([
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{6}Z$/u),
    ]);
    expect(drainLines(again.stdout)).toEqual([
      "Accounting: 1 ready story, in drain order, on feature/accounting",
      "  total  Total each story's tokens",
      "total: skipped: it depends on report, which needs a human",
      "Accounting: 0 drained, 1 skipped, on feature/accounting",
      `Drain summary: ${summaryPath(secondDrains[0])}`,
    ]);
    expect(await repo.git("rev-parse", "feature/accounting")).toBe(featureTip);
    expect(
      await repo.git("branch", "--list", "story/*", "feature-review/*"),
    ).toBe(storyBranches);
    expect(await storyFiles(repo)).toEqual(filesAfterFirst);
    expect(await stub.invocations()).toHaveLength(calls);
    expect(await untouched(repo)).toEqual(before);
    // It ran no agent call, so it added no line to any ledger, and started
    // no story run.
    expect(await ledgerLines(runs)).toEqual(lines);
    expect(await storyRunFiles(runs)).toEqual(states);
    // Its drain folder holds only its drain summary, which says that the
    // total was skipped and the feature review didn't run.
    const secondFolder = path.join(runs, secondDrains[0] ?? "");
    expect(await readdir(secondFolder)).toEqual(["summary.md"]);
    expect(
      sectionOf(
        await readFile(path.join(secondFolder, "summary.md"), "utf8"),
        "Stories",
      ),
    ).toEqual([
      "| Story | Title | Outcome |",
      "| --- | --- | --- |",
      "| `total` | Total each story's tokens | skipped: it depends on report, which needs a human |",
      "",
      "Feature review: didn't run, since no story drained.",
    ]);
  },
  DRAIN_TIMEOUT,
);

test(
  "waits out the subscription limit when the implementer hits it, then resumes its session and drains the story",
  async () => {
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
    });
    // UI/UX alone, with no UI globs, applies to no story and isn't part of
    // the feature review, so the drain runs no lens.
    await commitOn(repo, "main", {
      ".sandcastle-drain/config.yaml": `${FULL_CHECK}\nlenses: [ui-ux]\n`,
    });
    // The five-hour window resets a second after the stub reports it.
    const resetSoon = { secondsFromNow: 1 };
    const stub = await installStubClaude({
      calls: [
        {
          promptContains: [IMPLEMENTER_TEXT, LEDGER_TEXT],
          commits: [
            {
              message: "feat(ledger): record every agent call",
              files: { "ledger.txt": "one line per agent call\n" },
            },
          ],
          sessionId: LEDGER_SESSION,
          // A limit hit as spike 4's replay of a real one showed it (ADR
          // 0004), after a rate_limit_event that names the window.
          stream: [
            {
              rateLimit: {
                status: "rejected",
                resetsAt: resetSoon,
                rateLimitType: "five_hour",
                unifiedWindows: {
                  five_hour: {
                    utilization: 1,
                    resetsAt: resetSoon,
                    status: "rejected",
                  },
                  seven_day: {
                    utilization: 0.49,
                    resetsAt: { secondsFromNow: 3 * 24 * 60 * 60 },
                    status: "allowed",
                  },
                },
              },
            },
            { rateLimitError: SESSION_LIMIT },
          ],
          result: {
            is_error: true,
            api_error_status: 429,
            result: SESSION_LIMIT,
            modelUsage: {},
          },
          resultWithout: ["terminal_reason", "model_usage_since_last_result"],
        },
        {
          promptContains: LIMIT_RETRY_TEXT,
          stream: [
            {
              text: result({
                outcome: "done",
                criteria: [
                  {
                    criterion: "It works.",
                    met: true,
                    evidence: "ledger.txt has a line.",
                  },
                ],
                summary: LEDGER_SUMMARY,
              }),
            },
          ],
        },
      ],
    });

    const run = await runNode(repo.path, DRAIN_CLI, [
      await tempFolder("drain-root-"),
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    const runs = path.join(repo.path, ".sandcastle-drain", "runs");
    const [drain] = (await readdir(runs)).filter(
      (name) => name !== "story-runs",
    );
    expect(
      drainLines(run.stdout).map((line) =>
        line.replace(
          /(waiting until )\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC \(.+\)$/u,
          "$1<time> UTC (<wait>)",
        ),
      ),
    ).toEqual([
      "Accounting: 1 ready story, in drain order, on feature/accounting, cut from main",
      "  ledger  Record every agent call",
      "ledger: started on story/accounting/ledger",
      "ledger: implementer started (claude-opus-5-5, effort xhigh)",
      "ledger: implementer's agent call: <time>, 0 tokens, ~$0.00",
      "ledger: implementer hit the subscription limit (five-hour window), waiting until <time> UTC (<wait>)",
      "ledger: the subscription limit has reset, so the implementer resumes its session",
      "ledger: implementer's agent call: <time>, 0 tokens, ~$0.00",
      "ledger: implementer returned done, with 1 commit",
      "ledger: full check tests passed, <time>",
      "ledger: drained",
      "Accounting: 1 drained, on feature/accounting",
      `Drain summary: ${summaryPath(drain)}`,
    ]);
    // The call that hit the limit has its ledger line, with no terminal
    // reason, as the real hit's result has none, and so has its limit retry.
    const lines = await ledgerLines(runs);
    expect(lines).toMatchObject([
      {
        kind: "agent-call",
        step: "implementer",
        outcome: "rate-limited",
        terminalReason: null,
        transcript: "ledger/1-implementer.transcript.jsonl",
      },
      {
        kind: "agent-call",
        step: "implementer",
        outcome: "returned",
        terminalReason: "completed",
      },
      { kind: "check-run", check: "tests", outcome: "passed" },
    ]);
    // The limit retry resumed the session of the call the limit stopped.
    const invocations = await stub.invocations();
    expect(invocations).toHaveLength(2);
    const retry = invocations.find(({ prompt }) =>
      prompt.includes(LIMIT_RETRY_TEXT),
    );
    expect(flagValue(retry?.args ?? [], "--resume")).toBe(LEDGER_SESSION);
    // It started no sooner than 10 s after the reset that the stopped call's
    // transcript holds.
    const drainFile = (file: string) =>
      readFile(path.join(runs, drain ?? "", ...file.split("/")), "utf8");
    const reset = resetIn(await drainFile(pathOf(lines[0], "transcript")));
    expect(Date.parse(startedAtOf(lines[1]))).toBeGreaterThanOrEqual(
      (reset + 10) * 1000,
    );
    // The story drained with the stopped call's commit, which landed on the
    // feature branch, and its saved implementer step counts that commit.
    expect(
      (await repo.git("rev-list", "main..feature/accounting")).split("\n"),
    ).toHaveLength(1);
    expect(await repo.git("show", "feature/accounting:ledger.txt")).toBe(
      "one line per agent call",
    );
    const state: unknown = JSON.parse(
      (await storyRunFiles(runs))["accounting/ledger/1.json"] ?? "",
    );
    expect(state).toMatchObject({
      steps: [
        {
          step: "implementer",
          outcome: { kind: "returned", commits: 1 },
          session: LEDGER_SESSION,
        },
        { step: "full-checks", round: 0 },
      ],
    });
    // The drain summary says which call hit the limit.
    expect(await drainFile("summary.md")).toContain(
      "[1-implementer (hit the subscription limit)](<ledger/1-implementer.transcript.jsonl>)",
    );
  },
  DRAIN_TIMEOUT,
);

test(
  "stops before any story, naming each key and its problem, when config.yaml is invalid",
  async () => {
    const stories = {
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
    };
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      ...stories,
    });
    await commitOn(repo, "main", {
      ".sandcastle-drain/config.yaml": [
        FULL_CHECK,
        "steps:",
        "  implementer:",
        "    compactAt: 50000",
        "  security:",
        "    effort: extreme",
        "",
      ].join("\n"),
    });
    const stub = await installStubClaude({ calls: [] });

    const run = await runNode(repo.path, DRAIN_CLI, [
      await tempFolder("drain-root-"),
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run accounting:\n" +
        "  .sandcastle-drain/config.yaml: steps.implementer.compactAt is 50000, but Claude Code ignores a compactAt under 100000 tokens\n" +
        '  .sandcastle-drain/config.yaml: steps.security.effort is "extreme", which isn\'t one of low, medium, high, xhigh, max\n',
    });
    expect(await repo.git("branch", "--list", "feature/*")).toBe("");
    expect(await repo.git("branch", "--list", "story/*")).toBe("");
    expect(await storyFiles(repo)).toEqual(stories);
    expect(await stub.invocations()).toEqual([]);
  },
  DRAIN_TIMEOUT,
);

test(
  "stops the drain, naming the error, when git can't cut the feature branch",
  async () => {
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
    });
    // Git can't make refs/heads/feature/accounting while refs/heads/feature is a branch.
    await repo.git("branch", "feature");
    const stub = await installStubClaude({ calls: [] });

    const run = await runNode(repo.path, DRAIN_CLI, [
      await tempFolder("drain-root-"),
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toMatch(/^drain stopped: .*feature\/accounting/);
  },
  DRAIN_TIMEOUT,
);

test.each([
  [
    "a merge commit",
    true,
    "with main merged in",
    "Merge branch 'main' into feature/accounting",
  ],
  ["a fast-forward", false, "fast-forwarded to main", "Change main"],
])(
  "merges main into the feature branch it finds by %s, and says so",
  async (_, featureMoved, says, subject) => {
    // The ledger waits on the budget, which needs a human, so it stays out
    // of a sandbox.
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT, {
        dependencies: ["budget"],
      }),
      "02-budget.md": story("Set a budget", "Each feature gets a budget.", {
        status: "needs-human",
      }),
    });
    await (featureMoved
      ? commitOn(repo, "feature/accounting", { "ledger.txt": "1\n" })
      : repo.git("branch", "feature/accounting", "main"));
    await commitOn(repo, "main", { "setup.txt": "1\n" });
    const stub = await installStubClaude({ calls: [] });

    const run = await runNode(repo.path, DRAIN_CLI, [
      await tempFolder("drain-root-"),
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    // Its only folder in the runs folder is the drain's, since it started no
    // story run.
    const drains = await readdir(
      path.join(repo.path, ".sandcastle-drain", "runs"),
    );
    expect(drainLines(run.stdout)).toEqual([
      `Accounting: 1 ready story, in drain order, on feature/accounting, ${says}`,
      "  ledger  Record every agent call",
      "ledger: skipped: it depends on budget, which needs a human",
      "Accounting: 0 drained, 1 skipped, on feature/accounting",
      `Drain summary: ${summaryPath(drains[0])}`,
    ]);
    expect(
      await repo.git("log", "-1", "--format=%s", "feature/accounting"),
    ).toBe(subject);
    expect(
      await repo.git(
        "merge-base",
        "--is-ancestor",
        "main",
        "feature/accounting",
      ),
    ).toBe("");
    // It opened no sandbox and saved no story run, but its drain summary
    // still leaves the repo's status clean.
    expect(await excluded(repo)).toContain(".sandcastle-drain/runs/");
    expect(await repo.git("status", "--porcelain")).toBe("");
  },
  DRAIN_TIMEOUT,
);

test(
  "refuses to start, saying why, while a worktree has the feature branch checked out",
  async () => {
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
    });
    await repo.git("branch", "feature/accounting", "main");
    await repo.git(
      "worktree",
      "add",
      "--quiet",
      await tempFolder("drain-worktree-"),
      "feature/accounting",
    );
    // The worktree's path as git lists it, which on Windows has forward
    // slashes.
    const worktree = (await repo.git("worktree", "list", "--porcelain"))
      .split("\n")
      .filter((line) => line.startsWith("worktree "))
      .map((line) => line.slice("worktree ".length))
      .at(-1);
    const stub = await installStubClaude({ calls: [] });

    const run = await runNode(repo.path, DRAIN_CLI, [
      await tempFolder("drain-root-"),
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run accounting:\n" +
        `  feature/accounting: is checked out in ${worktree}. drain moves the feature branch, so check out another branch there first\n`,
    });
    expect(await repo.git("branch", "--list", "story/*")).toBe("");
  },
  DRAIN_TIMEOUT,
);

test(
  "stops before any story, naming the files, when main conflicts with the feature branch",
  async () => {
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
    });
    const feature = await commitOn(repo, "feature/accounting", {
      "ledger.txt": "Ours.\n",
    });
    await commitOn(repo, "main", { "ledger.txt": "Theirs.\n" });
    const stub = await installStubClaude({ calls: [] });

    const run = await runNode(repo.path, DRAIN_CLI, [
      await tempFolder("drain-root-"),
      stub.binDir,
      "run",
      "accounting",
    ]);

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run accounting: merging main into feature/accounting conflicts in:\n" +
        "  ledger.txt\n" +
        "Merge main into feature/accounting yourself, then run drain again.\n",
    });
    expect(await repo.git("rev-parse", "feature/accounting")).toBe(feature);
    expect(await repo.git("branch", "--list", "story/*")).toBe("");
    // A drain that ends before any story writes no drain summary.
    const written = await readdir(path.join(repo.path, ".sandcastle-drain"), {
      recursive: true,
    }).catch(() => []);
    expect(written.filter((name) => name.endsWith("summary.md"))).toEqual([]);
  },
  DRAIN_TIMEOUT,
);

/**
 * drain's own lines of output, without the two lines that sandcastle logs
 * for each agent call, and without colours. The time of each agent call,
 * setup and check run, which varies from run to run, is written `<time>`.
 */
function drainLines(stdout: string): string[] {
  return stripVTControlCharacters(stdout)
    .split(/\r?\n/)
    .filter(
      (line) =>
        line !== "" &&
        !/^\[[a-z-]+\] Started on branch /u.test(line) &&
        !/^\s+tail -f /.test(line),
    )
    .map((line) =>
      line
        .replace(/(agent call: )[^,]+,/u, "$1<time>,")
        .replace(/((?:passed|failed \(exit \d+\)), ).+$/u, "$1<time>"),
    );
}

/**
 * Lines with each run of lines that match `pattern` sorted, for lines whose
 * order varies from run to run, such as those of agent calls that end in any
 * order.
 */
function sortedRuns(lines: readonly string[], pattern: RegExp): string[] {
  const sorted: string[] = [];
  let run: string[] = [];
  for (const line of lines) {
    if (pattern.test(line)) {
      run.push(line);
    } else {
      sorted.push(...run.toSorted(), line);
      run = [];
    }
  }
  return [...sorted, ...run.toSorted()];
}

/**
 * Where a drain's summary is, as drain names it: from the repo's root, with
 * the host's separators.
 */
function summaryPath(drain: string | undefined): string {
  return path.join(".sandcastle-drain", "runs", drain ?? "", "summary.md");
}

/** The lines of every drain's ledger in the runs folder, oldest drain first. */
async function ledgerLines(runs: string): Promise<unknown[]> {
  const lines: unknown[] = [];
  for (const drain of (await readdir(runs)).toSorted()) {
    const text = await readFile(
      path.join(runs, drain, "ledger.jsonl"),
      "utf8",
    ).catch(() => "");
    for (const line of text.split("\n").filter((each) => each !== "")) {
      lines.push(JSON.parse(line));
    }
  }
  return lines;
}

/**
 * Each file of the story runs' state in the runs folder, by its POSIX path
 * from `story-runs/`, in order, with its text.
 */
async function storyRunFiles(runs: string): Promise<Record<string, string>> {
  const folder = path.join(runs, "story-runs");
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(folder, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/"),
    )
    .toSorted();
  return Object.fromEntries(
    await Promise.all(
      files.map(async (file): Promise<[string, string]> => [
        file,
        await readFile(path.join(folder, ...file.split("/")), "utf8"),
      ]),
    ),
  );
}

/**
 * The lines of a drain summary's section, from the line after its
 * `## <heading>` and the blank one after that, to the one before the next
 * section's blank line.
 */
function sectionOf(markdown: string, heading: string): string[] {
  const all = markdown.split("\n");
  const start = all.indexOf(`## ${heading}`);
  if (start === -1) throw new Error(`The summary has no section ${heading}.`);
  const next = all.findIndex(
    (line, index) => index > start && line.startsWith("## "),
  );
  return all.slice(start + 2, next === -1 ? -1 : next - 1);
}

/**
 * When the subscription limit resets, in Unix seconds, as the
 * `rate_limit_event` in an agent call's transcript says.
 */
function resetIn(transcript: string): number {
  for (const line of transcript.split("\n").filter((each) => each !== "")) {
    const event: unknown = JSON.parse(line);
    if (
      typeof event === "object" &&
      event !== null &&
      Reflect.get(event, "type") === "rate_limit_event"
    ) {
      const info: unknown = Reflect.get(event, "rate_limit_info");
      const resetsAt: unknown =
        typeof info === "object" && info !== null
          ? Reflect.get(info, "resetsAt")
          : undefined;
      if (typeof resetsAt === "number") return resetsAt;
    }
  }
  throw new Error("The transcript has no rate_limit_event with a reset.");
}

/** When an agent call's ledger line says it started, in ISO 8601 UTC. */
function startedAtOf(line: unknown): string {
  const startedAt: unknown =
    typeof line === "object" && line !== null
      ? Reflect.get(line, "startedAt")
      : undefined;
  if (typeof startedAt === "string") return startedAt;
  throw new Error(`A ledger line with no startedAt: ${JSON.stringify(line)}`);
}

/** A ledger line's kind: `agent-call` or `check-run`. */
function kindOf(line: unknown): unknown {
  return typeof line === "object" && line !== null
    ? Reflect.get(line, "kind")
    : undefined;
}

/** An agent call's tokens in a ledger line, every kind added up, or 0. */
function tokensOf(line: unknown): number {
  const tokens: unknown =
    typeof line === "object" && line !== null
      ? Reflect.get(line, "tokens")
      : undefined;
  if (typeof tokens !== "object" || tokens === null) return 0;
  return ["input", "output", "cacheRead", "cacheWrite"].reduce(
    (sum, kind) => sum + Number(Reflect.get(tokens, kind)),
    0,
  );
}

/**
 * A ledger line's path to an agent call's transcript or a check run's
 * output, a POSIX path from its drain's folder.
 */
function pathOf(line: unknown, key: "transcript" | "output"): string {
  if (typeof line === "object" && line !== null) {
    const value: unknown = Reflect.get(line, key);
    if (typeof value === "string") return value;
  }
  throw new Error(`A ledger line with no ${key}: ${JSON.stringify(line)}`);
}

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

/** A story's file, ready and without dependencies unless it says otherwise. */
function story(
  title: string,
  text: string,
  {
    status = "ready",
    dependencies = [],
  }: {
    readonly status?: string;
    readonly dependencies?: readonly string[];
  } = {},
): string {
  return [
    "---",
    `title: ${title}`,
    `status: ${status}`,
    `dependencies: [${dependencies.join(", ")}]`,
    "---",
    "",
    text,
    "",
    "## Acceptance criteria",
    "",
    "- It works.",
    "",
  ].join("\n");
}

/** The text of each story file in the accounting feature, by its name. */
async function storyFiles(repo: ScratchRepo): Promise<Record<string, string>> {
  const folder = path.join(repo.path, "docs", "features", "accounting");
  const names = (await readdir(folder)).filter((name) => name !== "feature.md");
  return Object.fromEntries(
    await Promise.all(
      names.map(
        async (name) =>
          [name, await readFile(path.join(folder, name), "utf8")] as const,
      ),
    ),
  );
}

/** Story files with each drain note's date and time as `<date>`. */
async function undated(
  files: Promise<Record<string, string>>,
): Promise<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(await files).map(([name, text]) => [
      name,
      text.replaceAll(
        /^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC: /gmu,
        "- <date> UTC: ",
      ),
    ]),
  );
}

/** An implementer's reply that ends with this result. */
function result(json: unknown): string {
  return `Done.\n\n<implementer-result>\n${JSON.stringify(json)}\n</implementer-result>`;
}

/**
 * A scratch repo with these files committed in `docs/features/accounting/`,
 * and a config that names a full check.
 */
async function repoWithFeature(
  files: Record<string, string>,
): Promise<ScratchRepo> {
  const repo = await createScratchRepo();
  const folder = path.join(repo.path, "docs", "features", "accounting");
  await mkdir(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(folder, name), text);
  }
  await mkdir(path.join(repo.path, ".sandcastle-drain"));
  await writeFile(
    path.join(repo.path, ".sandcastle-drain", "config.yaml"),
    `${FULL_CHECK}\n`,
  );
  await repo.git("add", "docs", ".sandcastle-drain");
  await repo.git("commit", "--quiet", "--message", "docs: plan accounting");
  return repo;
}

/**
 * Commits files on a branch, cut from main if it's missing, and checks main
 * out again. A file's name is its POSIX path in the repo. Returns the commit.
 */
async function commitOn(
  repo: ScratchRepo,
  branch: string,
  files: Record<string, string>,
): Promise<string> {
  const exists = (await repo.git("branch", "--list", branch)) !== "";
  await repo.git(
    "switch",
    "--quiet",
    ...(exists ? [branch] : ["--create", branch, "main"]),
  );
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(repo.path, ...name.split("/"));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }
  await repo.git("add", "--", ...Object.keys(files));
  await repo.git("commit", "--quiet", "--message", `Change ${branch}`);
  const commit = await repo.git("rev-parse", "HEAD");
  await repo.git("switch", "--quiet", "main");
  return commit;
}

/** Gives the repo a bare origin in a temp folder, and pushes main to it. */
async function pushToOrigin(repo: ScratchRepo): Promise<void> {
  const origin = await tempFolder("drain-origin-");
  await repo.git("init", "--quiet", "--bare", origin);
  await repo.git("remote", "add", "origin", origin);
  await repo.git("push", "--quiet", "origin", "main");
}

/**
 * What a drain must leave as it was: origin's refs, main, the branch checked
 * out, the index, and the working tree's changes and untracked files, except
 * in the story files, where drain writes each story's status.
 */
async function untouched(repo: ScratchRepo) {
  const notStories = ["--", ".", ":(exclude)docs/features"];
  return {
    origin: await repo.git("ls-remote", "origin"),
    main: await repo.git("rev-parse", "main"),
    head: await repo.git("symbolic-ref", "HEAD"),
    index: await repo.git("ls-files", "--stage"),
    status: await repo.git(
      "status",
      "--porcelain",
      "--untracked-files=all",
      ...notStories,
    ),
    changes: await repo.git("diff", ...notStories),
  };
}

/** The lines of the repo's info/exclude. */
async function excluded(repo: ScratchRepo): Promise<string[]> {
  const file = path.resolve(
    repo.path,
    await repo.git("rev-parse", "--git-path", "info/exclude"),
  );
  return (await readFile(file, "utf8")).split(/\r?\n/);
}
