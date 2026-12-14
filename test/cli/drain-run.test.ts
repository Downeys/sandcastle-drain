// `drain run <feature>` as a process, in a scratch repo
// (docs/features/walking-skeleton/02-local-stories.md).
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import type { ScratchRepo } from "../types/scratch-repo.ts";
import { createScratchRepo } from "../utils/scratch-repo.ts";

const MAIN = path.resolve(import.meta.dirname, "..", "..", "src", "main.ts");

// Each test starts Node, which is slow to start on Windows.
const PROCESS_TIMEOUT = 30_000;

test(
  "says that drain's sandbox arrives in stage 3, and exits non-zero without touching git",
  async () => {
    const repo = await repoWithFeature("accounting", {
      "feature.md": FEATURE,
      "01-report.md": story("Sum up a drain", "ready", ["ledger"]),
      "02-ledger.md": story("Record every agent call", "ready"),
    });

    const run = await drain(repo.path, "run", "accounting");

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run accounting yet: drain's sandbox arrives in stage 3.\n",
    });
    expect(await branches(repo)).toEqual(["main"]);
    expect(await excluded(repo)).not.toContain(".sandcastle/");
  },
  PROCESS_TIMEOUT,
);

test(
  "says when a feature has no ready stories, and makes no branch",
  async () => {
    const repo = await repoWithFeature("accounting", {
      "feature.md": FEATURE,
      "01-ledger.md": story("Record every agent call", "drained"),
    });

    const run = await drain(repo.path, "run", "accounting");

    expect(run).toEqual({
      exitCode: 0,
      stdout: "Accounting: no ready stories\n",
      stderr: "",
    });
    expect(await branches(repo)).toEqual(["main"]);
  },
  PROCESS_TIMEOUT,
);

test(
  "names each broken file and the reason, and exits non-zero",
  async () => {
    const repo = await repoWithFeature("accounting", {
      "feature.md": FEATURE,
      "01-report.md": story("Sum up a drain", "doing"),
      "02-ledger.md":
        "---\ntitle: Ledger\nstatus: ready\ndependencies: []\n---\n",
    });

    const run = await drain(repo.path, "run", "accounting");

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run accounting:\n" +
        '  docs/features/accounting/01-report.md: status "doing" isn\'t one of draft, ready, in-progress, drained, needs-human\n' +
        "  docs/features/accounting/02-ledger.md: has no ## Acceptance criteria heading\n",
    });
  },
  PROCESS_TIMEOUT,
);

test(
  "names the stories in a dependency cycle, and exits non-zero",
  async () => {
    const repo = await repoWithFeature("accounting", {
      "feature.md": FEATURE,
      "01-report.md": story("Sum up a drain", "ready", ["ledger"]),
      "02-ledger.md": story("Record every agent call", "ready", ["report"]),
    });

    const run = await drain(repo.path, "run", "accounting");

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run accounting:\n" +
        "  docs/features/accounting/01-report.md, docs/features/accounting/02-ledger.md: depend on each other in a cycle: report → ledger → report\n",
    });
  },
  PROCESS_TIMEOUT,
);

test(
  "names the folder of a feature that isn't there, and exits non-zero",
  async () => {
    const repo = await repoWithFeature("accounting", { "feature.md": FEATURE });

    const run = await drain(repo.path, "run", "billing");

    expect(run).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "drain can't run billing:\n" +
        "  docs/features/billing/: there's no such feature folder\n",
    });
  },
  PROCESS_TIMEOUT,
);

test.each([[[]], [["run"]], [["deploy", "accounting"]]])(
  "shows how to use drain when given %j, and exits non-zero",
  async (args) => {
    const repo = await repoWithFeature("accounting", { "feature.md": FEATURE });

    const run = await drain(repo.path, ...args);

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toMatch(/Usage: drain/);
  },
  PROCESS_TIMEOUT,
);

test(
  "shows its help",
  async () => {
    const repo = await repoWithFeature("accounting", { "feature.md": FEATURE });

    const run = await drain(repo.path, "--help");

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/^Usage: drain /);
    expect(run.stdout).toContain("run <feature>");
    expect(run.stderr).toBe("");
  },
  PROCESS_TIMEOUT,
);

const FEATURE = "---\ntitle: Accounting\n---\n\nKeep count of tokens.\n";

function story(
  title: string,
  status: string,
  dependencies: readonly string[] = [],
): string {
  return [
    "---",
    `title: ${title}`,
    `status: ${status}`,
    `dependencies: [${dependencies.join(", ")}]`,
    "---",
    "",
    "## Acceptance criteria",
    "",
    "- It works.",
    "",
  ].join("\n");
}

/** A scratch repo with these files in `docs/features/<slug>/`. */
async function repoWithFeature(
  slug: string,
  files: Record<string, string>,
): Promise<ScratchRepo> {
  const repo = await createScratchRepo();
  const folder = path.join(repo.path, "docs", "features", slug);
  await mkdir(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(folder, name), text);
  }
  return repo;
}

/** The repo's local branches. */
async function branches(repo: ScratchRepo): Promise<string[]> {
  const list = await repo.git("branch", "--format=%(refname:short)");
  return list.split("\n");
}

/** The lines of the repo's info/exclude, or none if it has no such file. */
async function excluded(repo: ScratchRepo): Promise<string[]> {
  const file = path.resolve(
    repo.path,
    await repo.git("rev-parse", "--git-path", "info/exclude"),
  );
  const text = await readFile(file, "utf8").catch(() => "");
  return text.split(/\r?\n/);
}

/** Runs drain from source in `cwd`, without a shell. */
async function drain(
  cwd: string,
  ...args: readonly string[]
): Promise<{ exitCode: number | null; stdout: string; stderr: string }> {
  const child = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", MAIN, ...args],
    { cwd, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  return { exitCode, stdout, stderr };
}
