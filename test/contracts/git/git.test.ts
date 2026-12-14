// The Git contract's suite (.claude/rules/testing.md): every git cuts
// branches the same way.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { FakeGit } from "../../../src/application/contracts/git/fakes/fake-git.ts";
import type { Git } from "../../../src/application/contracts/git/git.ts";
import { HostGit } from "../../../src/infrastructure/host-git/host-git.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";

/** A repo as a test arranges it, and a way to see where its branches point. */
type Arranged = {
  readonly git: Git;
  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf: (branch: string) => Promise<string | undefined>;
};

type Implementation = {
  readonly name: string;
  /**
   * A repo with these branches. Each branch after the first is one commit
   * ahead of the first, so no two branches point at the same commit.
   */
  readonly arrange: (
    branches: readonly [string, ...string[]],
  ) => Promise<Arranged>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeGit",
    arrange: async (branches) => {
      const git = new FakeGit(
        Object.fromEntries(
          branches.map((branch, index) => [branch, `c${index}`]),
        ),
      );
      return { git, tipOf: async (branch) => git.tipOf(branch) };
    },
  },
  {
    name: "HostGit",
    arrange: async ([first, ...others]) => {
      const repo = await createScratchRepo();
      if (first !== "main") await repo.git("branch", "-m", "main", first);
      for (const [index, branch] of others.entries()) {
        await repo.git("branch", branch, await commitOnTop(repo, index));
      }
      return {
        git: new HostGit({ root: repo.path }),
        tipOf: (branch) => branchTip(repo, branch),
      };
    },
  },
];

describe.each(implementations)("$name", ({ arrange }) => {
  test("cuts a new branch from the tip of another", async () => {
    const { git, tipOf } = await arrange(["main"]);

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "created" });
    expect(await tipOf("feature/accounting")).toBe(await tipOf("main"));
  });

  test("leaves a branch that exists as it is", async () => {
    const { git, tipOf } = await arrange(["main", "feature/accounting"]);
    const before = await tipOf("feature/accounting");

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "exists" });
    expect(await tipOf("feature/accounting")).toBe(before);
  });

  test("cuts nothing from a branch that isn't there", async () => {
    const { git, tipOf } = await arrange(["trunk"]);

    const creation = await git.createBranch("feature/accounting", "main");

    expect(creation).toEqual({ kind: "missing-base" });
    expect(await tipOf("feature/accounting")).toBeUndefined();
  });

  test("cuts a branch whose name has slashes from another such branch", async () => {
    const { git, tipOf } = await arrange(["main", "feature/accounting"]);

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

/** A new commit on top of the first, the index-th, which no branch holds yet. */
async function commitOnTop(repo: ScratchRepo, index: number): Promise<string> {
  return repo.git(
    "commit-tree",
    "HEAD^{tree}",
    "-p",
    "HEAD",
    "-m",
    `commit ${index + 1}`,
  );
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
