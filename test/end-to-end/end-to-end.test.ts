// The end-to-end test (.claude/rules/testing.md): `drain run` drains a small
// feature in a scratch repo through real sandcastle and host git, with the
// stub `claude` and the test sandbox provider. Each story of the walking
// skeleton extends it.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { installStubClaude } from "../stub-claude/stub-claude.ts";
import type { ScratchRepo } from "../types/scratch-repo.ts";
import { runNode } from "../utils/run-node.ts";
import { createScratchRepo } from "../utils/scratch-repo.ts";
import { tempFolder } from "../utils/temp-folder.ts";

const DRAIN_CLI = path.join(import.meta.dirname, "drain-cli.ts");

// Each story opens a sandbox, whose commands Windows runs through Git for
// Windows' sh, which is slow to start.
const DRAIN_TIMEOUT = 120_000;

/** Text of each story's own, which its implementer's prompt holds and no other's does. */
const LEDGER_TEXT = "Every agent call appends a line to ledger.txt.";
const REPORT_TEXT = "The report sums up the ledger's lines per story.";

const LEDGER_SUMMARY =
  "Added ledger.txt, with a line for each call, and notes.";

test(
  "drains a feature of two stories: one is drained, and one needs a human",
  async () => {
    const repo = await repoWithFeature({
      "feature.md": "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n",
      "01-ledger.md": story("Record every agent call", LEDGER_TEXT),
      "02-report.md": story("Sum up a drain", REPORT_TEXT),
    });
    const stub = await installStubClaude({
      calls: [
        {
          promptContains: LEDGER_TEXT,
          commits: [
            {
              message: "feat(ledger): record every agent call",
              files: {
                "ledger.txt": "one line per agent call\n",
                "notes.txt": "Written on Windows.\r\nWith CRLF.\r\n",
              },
            },
          ],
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
        {
          promptContains: REPORT_TEXT,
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
    const main = await repo.git("rev-parse", "main");
    expect(await repo.git("rev-parse", "feature/accounting")).toBe(main);
    expect(
      await repo.git("rev-list", "main..story/accounting/ledger"),
    ).toHaveLength(40);
    expect(await repo.git("show", "story/accounting/ledger:ledger.txt")).toBe(
      "one line per agent call",
    );
    // Host git kept the CRs of the patch sandcastle applied.
    expect(await repo.git("show", "story/accounting/ledger:notes.txt")).toBe(
      "Written on Windows.\r\nWith CRLF.",
    );
    expect(await repo.git("rev-parse", "story/accounting/report")).toBe(main);

    const reportPrompt = (await stub.invocations()).find(({ prompt }) =>
      prompt.includes(REPORT_TEXT),
    )?.prompt;
    expect(reportPrompt).toContain(LEDGER_SUMMARY);

    expect(await excluded(repo)).toContain(".sandcastle/");
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain(
      ".sandcastle",
    );
    expect(await repo.git("status", "--porcelain")).toBe("");
    expect(await repo.git("branch", "--show-current")).toBe("main");
  },
  DRAIN_TIMEOUT,
);

function story(title: string, text: string): string {
  return [
    "---",
    `title: ${title}`,
    "status: ready",
    "dependencies: []",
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

/** An implementer's reply that ends with this result. */
function result(json: unknown): string {
  return `Done.\n\n<implementer-result>\n${JSON.stringify(json)}\n</implementer-result>`;
}

/** A scratch repo with these files committed in `docs/features/accounting/`. */
async function repoWithFeature(
  files: Record<string, string>,
): Promise<ScratchRepo> {
  const repo = await createScratchRepo();
  const folder = path.join(repo.path, "docs", "features", "accounting");
  await mkdir(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(folder, name), text);
  }
  await repo.git("add", "docs");
  await repo.git("commit", "--quiet", "--message", "docs: plan accounting");
  return repo;
}

/** The lines of the repo's info/exclude. */
async function excluded(repo: ScratchRepo): Promise<string[]> {
  const file = path.resolve(
    repo.path,
    await repo.git("rev-parse", "--git-path", "info/exclude"),
  );
  return (await readFile(file, "utf8")).split(/\r?\n/);
}
