// The Git contract's suite (.claude/rules/testing.md): every git cuts
// branches the same way.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { FakeGit } from "../../../src/application/contracts/git/fakes/fake-git.ts";
import type { Git } from "../../../src/application/contracts/git/git.ts";
import { HostGit } from "../../../src/infrastructure/host-git/host-git.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";

/** A repo as a test arranges it, and ways to see its history. */
type Arranged = {
  readonly git: Git;
  /**
   * Commits these files, by their paths with `/`, on top of a branch, after
   * cutting the branch from the base branch if it's missing. Returns the
   * commit.
   */
  readonly commit: (
    branch: string,
    files: Readonly<Record<string, string>>,
  ) => Promise<string>;
  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf: (branch: string) => Promise<string | undefined>;
};

type Implementation = {
  readonly name: string;
  /**
   * A repo whose base branch, `main` unless the test names another, holds one
   * commit.
   */
  readonly arrange: (base?: string) => Promise<Arranged>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeGit",
    arrange: async (base) => {
      const git = new FakeGit(base === undefined ? {} : { base });
      return {
        git,
        commit: async (branch, files) => git.commit(branch, files),
        tipOf: async (branch) => git.tipOf(branch),
      };
    },
  },
  {
    name: "HostGit",
    arrange: async (base = "main") => {
      const repo = await createScratchRepo();
      if (base !== "main") await repo.git("branch", "-m", "main", base);
      return {
        git: new HostGit({ root: repo.path }),
        commit: (branch, files) => commitFiles(repo, base, branch, files),
        tipOf: (branch) => branchTip(repo, branch),
      };
    },
  },
];

describe.each(implementations)("$name", ({ arrange }) => {
  test("cuts a new branch from the tip of another", async () => {
    const { git, tipOf } = await arrange();

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "created" });
    expect(await tipOf("feature/accounting")).toBe(await tipOf("main"));
  });

  test("leaves a branch that exists as it is", async () => {
    const { git, commit, tipOf } = await arrange();
    const before = await commit("feature/accounting", { "ledger.txt": "1\n" });

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "exists" });
    expect(await tipOf("feature/accounting")).toBe(before);
  });

  test("cuts nothing from a branch that isn't there", async () => {
    const { git, tipOf } = await arrange("trunk");

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "missing-base" });
    expect(await tipOf("feature/accounting")).toBeUndefined();
  });

  test("cuts a branch whose name has slashes from another such branch", async () => {
    const { git, commit, tipOf } = await arrange();
    await commit("feature/accounting", { "ledger.txt": "1\n" });

    const creation = await git.createBranch(
      "story/accounting/ledger",
      "feature/accounting",
    );

    expect(creation).toEqual({ kind: "created" });
    expect(await tipOf("story/accounting/ledger")).toBe(
      await tipOf("feature/accounting"),
    );
  });
});

describe("HostGit, at the edge", () => {
  test("leaves HEAD, the index, and staged, changed and untracked files as they were", async () => {
    const repo = await createScratchRepo();
    await writeFile(path.join(repo.path, "staged.txt"), "staged\n");
    await repo.git("add", "staged.txt");
    await writeFile(path.join(repo.path, "README.md"), "# Changed\n");
    await writeFile(path.join(repo.path, "untracked.txt"), "untracked\n");
    const before = await workingState(repo);

    const creation = await new HostGit({ root: repo.path }).createBranch(
      "feature/accounting",
      "main",
    );

    expect(creation).toEqual({ kind: "created" });
    expect(await workingState(repo)).toEqual(before);
  });

  test("cuts from the branch it names, not from HEAD", async () => {
    const repo = await createScratchRepo();
    await repo.git("switch", "--quiet", "-c", "spike");
    await repo.git("commit", "--quiet", "--allow-empty", "--message", "spike");

    await new HostGit({ root: repo.path }).createBranch(
      "feature/accounting",
      "main",
    );

    expect(await branchTip(repo, "feature/accounting")).toBe(
      await branchTip(repo, "main"),
    );
  });

  test("takes neither a tag nor a remote branch for the branch to cut from", async () => {
    const repo = await createScratchRepo();
    await repo.git("branch", "-m", "main", "trunk");
    await repo.git("tag", "main");
    await repo.git("update-ref", "refs/remotes/origin/main", "trunk");

    const creation = await new HostGit({ root: repo.path }).createBranch(
      "feature/accounting",
      "main",
    );

    expect(creation).toEqual({ kind: "missing-base" });
    expect(await branchTip(repo, "feature/accounting")).toBeUndefined();
  });
});

/**
 * Commits files on a branch through the scratch repo's working tree, then
 * checks the base branch out again.
 */
async function commitFiles(
  repo: ScratchRepo,
  base: string,
  branch: string,
  files: Readonly<Record<string, string>>,
): Promise<string> {
  const exists = (await branchTip(repo, branch)) !== undefined;
  await repo.git(
    "switch",
    "--quiet",
    ...(exists ? [branch] : ["--create", branch, base]),
  );
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(repo.path, ...file.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, text);
  }
  await repo.git("add", "--", ...Object.keys(files));
  await repo.git(
    "commit",
    "--quiet",
    "--message",
    `Change ${Object.keys(files).join(", ")}`,
  );
  const tip = await repo.git("rev-parse", "HEAD");
  await repo.git("switch", "--quiet", base);
  return tip;
}

async function branchTip(
  repo: ScratchRepo,
  branch: string,
): Promise<string | undefined> {
  return repo
    .git("rev-parse", "--verify", "--quiet", `refs/heads/${branch}`)
    .catch(() => undefined);
}

/** Where HEAD points, what the index holds, and the files' status and text. */
async function workingState(repo: ScratchRepo): Promise<unknown> {
  const text = (file: string) => readFile(path.join(repo.path, file), "utf8");
  return {
    head: await repo.git("symbolic-ref", "HEAD"),
    commit: await repo.git("rev-parse", "HEAD"),
    index: await repo.git("ls-files", "--stage"),
    status: await repo.git("status", "--porcelain=v1", "--untracked-files=all"),
    files: [
      await text("README.md"),
      await text("staged.txt"),
      await text("untracked.txt"),
    ],
  };
}
