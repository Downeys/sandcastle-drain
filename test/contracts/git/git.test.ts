// The Git contract's suite (.claude/rules/testing.md): every git cuts
// branches the same way.
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { FakeGit } from "../../../src/application/contracts/git/fakes/fake-git.ts";
import type { Git } from "../../../src/application/contracts/git/git.ts";
import type { ChangedFile } from "../../../src/domain/review/changes/types/changed-file.ts";
import type { SquashCommit } from "../../../src/domain/delivery/squash-commit/squash-commit.ts";
import { HostGit } from "../../../src/infrastructure/host-git/host-git.ts";
import type { ScratchRepo } from "../../types/scratch-repo.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";
import { tempFolder } from "../../utils/temp-folder.ts";

/** A repo as a test arranges it, and ways to see its history. */
type Arranged = {
  readonly git: Git;
  /**
   * Commits these files, by their paths with `/`, on top of a branch, after
   * cutting the branch from the base branch if it's missing, and deletes each
   * file given as null. Returns the commit.
   */
  readonly commit: (
    branch: string,
    files: Readonly<Record<string, string | null>>,
  ) => Promise<string>;
  /**
   * Checks a branch out in a worktree of its own, as a person might, and
   * returns the worktree's path.
   */
  readonly checkOut: (branch: string) => Promise<string>;
  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf: (branch: string) => Promise<string | undefined>;
  /** A commit's parents and the first line of its message. */
  readonly commitOf: (commit: string) => Promise<CommitSeen>;
  /** Every file in a commit, by its path with `/`, with its text. */
  readonly filesOf: (commit: string) => Promise<Record<string, string>>;
};

type CommitSeen = {
  readonly parents: readonly string[];
  readonly subject: string;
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
      const seen = (commit: string) => {
        const found = git.commitOf(commit);
        if (found === undefined) throw new Error(`No commit ${commit}.`);
        return found;
      };
      return {
        git,
        commit: async (branch, files) => git.commit(branch, files),
        checkOut: async (branch) => {
          const worktree = `/worktrees/${branch.replaceAll("/", "-")}`;
          git.checkOut(branch, worktree);
          return worktree;
        },
        tipOf: async (branch) => git.tipOf(branch),
        commitOf: async (commit) => {
          const { parents, message } = seen(commit);
          return { parents, subject: message.split("\n", 1)[0] ?? "" };
        },
        filesOf: async (commit) => ({ ...seen(commit).files }),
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
        checkOut: async (branch) => {
          const folder = await tempFolder("drain-worktree-");
          await repo.git("worktree", "add", "--quiet", folder, branch);
          // The path as git lists it, which on Windows has forward slashes.
          const listed = (await repo.git("worktree", "list", "--porcelain"))
            .split("\n")
            .filter((line) => line.startsWith("worktree "))
            .map((line) => line.slice("worktree ".length))
            .at(-1);
          return listed ?? folder;
        },
        tipOf: (branch) => branchTip(repo, branch),
        commitOf: async (commit) => {
          const [parents = "", subject = ""] = (
            await repo.git("log", "-1", "--format=%P%x00%s", commit)
          ).split("\0");
          return { parents: parents.split(" ").filter(Boolean), subject };
        },
        filesOf: (commit) => filesAt(repo, commit),
      };
    },
  },
];

/** The squash commit of the ledger story, whose summary has two paragraphs. */
const LEDGER_SQUASH: SquashCommit = {
  kind: "story",
  story: "ledger",
  subject: "feat(ledger): record every agent call",
  summary: "Recorded every agent call.\n\nIts lines are JSON.",
};

/** The squash commit of the report story, as a drain would make it. */
const REPORT_SQUASH: SquashCommit = {
  kind: "story",
  story: "report",
  subject: "feat(report): sum up a drain",
  summary: "Summed up the ledger per story.",
};

/**
 * The squash commit of the accounting feature's review, as a drain would make
 * it after its polisher fixed two findings.
 */
const FEATURE_REVIEW_SQUASH: SquashCommit = {
  kind: "feature-review",
  feature: "accounting",
  subject: "fix(accounting): keep count of tokens",
  summary: "- Kept count of tokens.\n- Named the ledger's file.",
};

// A HostGit test starts up to twenty git processes, which start slowly on
// Windows while the other test files run.
const GIT_TIMEOUT = 30_000;

describe.each(implementations)(
  "$name",
  ({ arrange }) => {
    test("cuts a new branch from the tip of another", async () => {
      const { git, tipOf } = await arrange();

      const creation = await git.createBranch("feature/accounting", "main");

      expect(creation).toEqual({ kind: "created" });
      expect(await tipOf("feature/accounting")).toBe(await tipOf("main"));
    });

    test("leaves a branch that exists as it is", async () => {
      const { git, commit, tipOf } = await arrange();
      const before = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });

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

    test("leaves a branch that holds the other as it is", async () => {
      const { git, commit, tipOf } = await arrange();
      const before = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });

      const merge = await git.mergeBranch("main", "feature/accounting");

      expect(merge).toEqual({ kind: "up-to-date" });
      expect(await tipOf("feature/accounting")).toBe(before);
    });

    test("fast-forwards a branch that has nothing of its own", async () => {
      const { git, commit, tipOf } = await arrange();
      await git.createBranch("feature/accounting", "main");
      const main = await commit("main", { "setup.txt": "1\n" });

      const merge = await git.mergeBranch("main", "feature/accounting");

      expect(merge).toEqual({ kind: "fast-forwarded" });
      expect(await tipOf("feature/accounting")).toBe(main);
    });

    test("merges branches that both moved into a commit with both as parents", async () => {
      const { git, commit, tipOf, commitOf, filesOf } = await arrange();
      const feature = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });
      const main = await commit("main", { "docs/setup.md": "# Setup\n" });

      const merge = await git.mergeBranch("main", "feature/accounting");

      expect(merge).toEqual({ kind: "merged" });
      const tip = (await tipOf("feature/accounting")) ?? "";
      expect(await commitOf(tip)).toEqual({
        parents: [feature, main],
        subject: "Merge branch 'main' into feature/accounting",
      });
      expect(await filesOf(tip)).toEqual({
        "README.md": "# Scratch repo\n",
        "docs/setup.md": "# Setup\n",
        "ledger.txt": "1\n",
      });
    });

    test("names the files that conflict, and leaves the branch as it was", async () => {
      const { git, commit, tipOf } = await arrange();
      const feature = await commit("feature/accounting", {
        "README.md": "# Accounting\n",
        "docs/read me.md": "Ours.\n",
      });
      await commit("main", {
        "README.md": "# Main\n",
        "docs/read me.md": "Theirs.\n",
        "setup.txt": "1\n",
      });

      const merge = await git.mergeBranch("main", "feature/accounting");

      expect(merge).toEqual({
        kind: "conflict",
        files: ["README.md", "docs/read me.md"],
      });
      expect(await tipOf("feature/accounting")).toBe(feature);
    });

    test("merges nothing from a branch that isn't there", async () => {
      const { git, commit, tipOf } = await arrange("trunk");
      const feature = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });

      const merge = await git.mergeBranch("main", "feature/accounting");

      expect(merge).toEqual({ kind: "missing-base" });
      expect(await tipOf("feature/accounting")).toBe(feature);
    });

    test("moves no branch that a worktree has checked out, and names the worktree", async () => {
      const { git, commit, checkOut, tipOf } = await arrange();
      const feature = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });
      await commit("main", { "setup.txt": "1\n" });
      const worktree = await checkOut("feature/accounting");

      const merge = await git.mergeBranch("main", "feature/accounting");

      expect(merge).toEqual({ kind: "checked-out", worktree });
      expect(await tipOf("feature/accounting")).toBe(feature);
    });

    test("renames a branch, which keeps its tip", async () => {
      const { git, commit, tipOf } = await arrange();
      const story = await commit("story/accounting/ledger", {
        "ledger.txt": "1\n",
      });

      const rename = await git.renameBranch(
        "story/accounting/ledger",
        "story/accounting/ledger-attempt-1",
      );

      expect(rename).toEqual({ kind: "renamed" });
      expect(await tipOf("story/accounting/ledger")).toBeUndefined();
      expect(await tipOf("story/accounting/ledger-attempt-1")).toBe(story);
    });

    test("renames nothing to a branch that exists, and leaves both as they were", async () => {
      const { git, commit, tipOf } = await arrange();
      const story = await commit("story/accounting/ledger", {
        "ledger.txt": "2\n",
      });
      const attempt = await commit("story/accounting/ledger-attempt-1", {
        "ledger.txt": "1\n",
      });

      const rename = await git.renameBranch(
        "story/accounting/ledger",
        "story/accounting/ledger-attempt-1",
      );

      expect(rename).toEqual({ kind: "exists" });
      expect(await tipOf("story/accounting/ledger")).toBe(story);
      expect(await tipOf("story/accounting/ledger-attempt-1")).toBe(attempt);
    });

    test("renames no branch that a worktree has checked out, and names the worktree", async () => {
      const { git, commit, checkOut, tipOf } = await arrange();
      const story = await commit("story/accounting/ledger", {
        "ledger.txt": "1\n",
      });
      const worktree = await checkOut("story/accounting/ledger");

      const rename = await git.renameBranch(
        "story/accounting/ledger",
        "story/accounting/ledger-attempt-1",
      );

      expect(rename).toEqual({ kind: "checked-out", worktree });
      expect(await tipOf("story/accounting/ledger")).toBe(story);
      expect(await tipOf("story/accounting/ledger-attempt-1")).toBeUndefined();
    });

    test("squashes a branch onto another as one commit with the branch's files", async () => {
      const { git, commit, tipOf, commitOf, filesOf } = await arrange();
      const feature = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });
      await git.createBranch("story/accounting/report", "feature/accounting");
      await commit("story/accounting/report", { "report.txt": "1\n" });
      const story = await commit("story/accounting/report", {
        "ledger.txt": "2\n",
      });

      const squash = await git.squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      const tip = (await tipOf("feature/accounting")) ?? "";
      expect(squash).toEqual({ kind: "squashed", commit: tip });
      expect(await commitOf(tip)).toEqual({
        parents: [feature],
        subject: "feat(report): sum up a drain",
      });
      expect(await filesOf(tip)).toEqual({
        "README.md": "# Scratch repo\n",
        "ledger.txt": "2\n",
        "report.txt": "1\n",
      });
      expect(await tipOf("story/accounting/report")).toBe(story);
    });

    test("squashes nothing onto a branch that moved since the other was cut from it", async () => {
      const { git, commit, tipOf } = await arrange();
      await git.createBranch("feature/accounting", "main");
      await git.createBranch("story/accounting/report", "feature/accounting");
      await commit("story/accounting/report", { "report.txt": "1\n" });
      const feature = await commit("feature/accounting", {
        "ledger.txt": "1\n",
      });

      const squash = await git.squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(squash).toEqual({ kind: "diverged" });
      expect(await tipOf("feature/accounting")).toBe(feature);
    });

    test("squashes nothing onto a branch that a worktree has checked out, and names the worktree", async () => {
      const { git, commit, checkOut, tipOf } = await arrange();
      await git.createBranch("feature/accounting", "main");
      const feature = await tipOf("feature/accounting");
      await git.createBranch("story/accounting/report", "feature/accounting");
      await commit("story/accounting/report", { "report.txt": "1\n" });
      const worktree = await checkOut("feature/accounting");

      const squash = await git.squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(squash).toEqual({ kind: "checked-out", worktree });
      expect(await tipOf("feature/accounting")).toBe(feature);
    });

    test("lists the stories landed on a branch since its base, oldest first, with their summaries", async () => {
      const { git, commit } = await arrange();
      await git.createBranch("feature/accounting", "main");
      await git.createBranch("story/accounting/ledger", "feature/accounting");
      await commit("story/accounting/ledger", { "ledger.txt": "1\n" });
      await git.squashBranch(
        "story/accounting/ledger",
        "feature/accounting",
        LEDGER_SQUASH,
      );
      // A person's own commit, and a merge of main, name no story.
      await commit("feature/accounting", { "hotfix.txt": "1\n" });
      await commit("main", { "setup.txt": "1\n" });
      await git.mergeBranch("main", "feature/accounting");
      await git.createBranch("story/accounting/report", "feature/accounting");
      await commit("story/accounting/report", { "report.txt": "1\n" });
      await git.squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      const landed = await git.landedStories("feature/accounting", "main");

      expect(landed).toEqual([
        {
          story: "ledger",
          summary: "Recorded every agent call.\n\nIts lines are JSON.",
        },
        { story: "report", summary: "Summed up the ledger per story." },
      ]);
    });

    test("lands a feature review's polish as one commit, which names no story", async () => {
      const { git, commit, tipOf, commitOf, filesOf } = await arrange();
      await git.createBranch("feature/accounting", "main");
      await git.createBranch("story/accounting/ledger", "feature/accounting");
      await commit("story/accounting/ledger", { "ledger.txt": "1\n" });
      await git.squashBranch(
        "story/accounting/ledger",
        "feature/accounting",
        LEDGER_SQUASH,
      );
      const feature = await tipOf("feature/accounting");
      await git.createBranch("feature-review/accounting", "feature/accounting");
      await commit("feature-review/accounting", { "ledger.txt": "2\n" });

      const squash = await git.squashBranch(
        "feature-review/accounting",
        "feature/accounting",
        FEATURE_REVIEW_SQUASH,
      );

      const tip = (await tipOf("feature/accounting")) ?? "";
      expect(squash).toEqual({ kind: "squashed", commit: tip });
      expect(await commitOf(tip)).toEqual({
        parents: [feature],
        subject: "fix(accounting): keep count of tokens",
      });
      expect(await filesOf(tip)).toEqual({
        "README.md": "# Scratch repo\n",
        "ledger.txt": "2\n",
      });
      expect(await git.landedStories("feature/accounting", "main")).toEqual([
        {
          story: "ledger",
          summary: "Recorded every agent call.\n\nIts lines are JSON.",
        },
      ]);
    });

    test("lists no story on a branch that has none of its own", async () => {
      const { git } = await arrange();
      await git.createBranch("feature/accounting", "main");

      expect(await git.landedStories("feature/accounting", "main")).toEqual([]);
    });

    test("gives the files a branch added, changed and deleted since it left its base, by path, with their line counts and diffs", async () => {
      const { git, commit, tipOf } = await arrange();
      await commit("main", {
        "ledger.ts": "one\ntwo\nthree\nfour\n",
        "old.txt": "gone\n",
      });
      await git.createBranch("story/accounting/ledger", "main");
      await commit("story/accounting/ledger", {
        "ledger.ts": "one\nTWO\nTHREE\nfour\n",
        "old.txt": null,
        "src/ledger/new.ts": "first\nsecond\n",
      });

      const changes = await git.changes("story/accounting/ledger", "main");

      expect(changes).toEqual({
        base: await tipOf("main"),
        head: await tipOf("story/accounting/ledger"),
        files: [
          textChange("ledger.ts", { added: 2, deleted: 2 }),
          textChange("old.txt", { added: 0, deleted: 1 }),
          textChange("src/ledger/new.ts", { added: 2, deleted: 0 }),
        ],
      });
      expect(changes.files.map(shapeOf)).toEqual([
        [
          "diff --git a/ledger.ts b/ledger.ts",
          "--- a/ledger.ts",
          "+++ b/ledger.ts",
          "-two",
          "-three",
          "+TWO",
          "+THREE",
        ],
        [
          "diff --git a/old.txt b/old.txt",
          "--- a/old.txt",
          "+++ /dev/null",
          "-gone",
        ],
        [
          "diff --git a/src/ledger/new.ts b/src/ledger/new.ts",
          "--- /dev/null",
          "+++ b/src/ledger/new.ts",
          "+first",
          "+second",
        ],
      ]);
    });

    test("leaves out a change the branch made and then took back", async () => {
      const { git, commit } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      await commit("story/accounting/ledger", {
        "README.md": "# Accounting\n",
        "ledger.txt": "1\n",
      });
      await commit("story/accounting/ledger", {
        "README.md": "# Scratch repo\n",
      });

      const changes = await git.changes("story/accounting/ledger", "main");

      expect(changes.files).toEqual([
        textChange("ledger.txt", { added: 1, deleted: 0 }),
      ]);
    });

    test("leaves out what the base gained after the branch left it, and gives the commit where it left as the base", async () => {
      const { git, commit, tipOf } = await arrange();
      const left = await tipOf("main");
      await git.createBranch("story/accounting/ledger", "main");
      await commit("main", { "setup.txt": "1\n" });
      await commit("story/accounting/ledger", { "ledger.txt": "1\n" });

      const changes = await git.changes("story/accounting/ledger", "main");

      expect(changes.base).toBe(left);
      expect(changes.files).toEqual([
        textChange("ledger.txt", { added: 1, deleted: 0 }),
      ]);
    });

    test("counts from the base's tip once the branch has merged the base in", async () => {
      const { git, commit, tipOf } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      await commit("story/accounting/ledger", { "ledger.txt": "1\n" });
      await commit("main", { "setup.txt": "1\n" });
      await git.mergeBranch("main", "story/accounting/ledger");

      const changes = await git.changes("story/accounting/ledger", "main");

      expect(changes).toEqual({
        base: await tipOf("main"),
        head: await tipOf("story/accounting/ledger"),
        files: [textChange("ledger.txt", { added: 1, deleted: 0 })],
      });
    });

    test("gives no files for a branch with no changes of its own", async () => {
      const { git, tipOf } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      const main = await tipOf("main");

      expect(await git.changes("story/accounting/ledger", "main")).toEqual({
        base: main,
        head: main,
        files: [],
      });
    });

    test("gives the files a branch changed since one of its commits, with that commit as the base and the branch's tip as the head", async () => {
      const { git, commit, tipOf } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      const reviewed = await commit("story/accounting/ledger", {
        "ledger.txt": "1\n",
        "report.txt": "1\n",
      });
      await commit("story/accounting/ledger", {
        "ledger.txt": "1\n2\n",
        "polished.txt": "1\n",
      });

      const changes = await git.changesSince(
        "story/accounting/ledger",
        reviewed,
      );

      expect(changes).toEqual({
        base: reviewed,
        head: await tipOf("story/accounting/ledger"),
        files: [
          textChange("ledger.txt", { added: 1, deleted: 0 }),
          textChange("polished.txt", { added: 1, deleted: 0 }),
        ],
      });
      expect(changes.files.map(shapeOf)).toEqual([
        [
          "diff --git a/ledger.txt b/ledger.txt",
          "--- a/ledger.txt",
          "+++ b/ledger.txt",
          "+2",
        ],
        [
          "diff --git a/polished.txt b/polished.txt",
          "--- /dev/null",
          "+++ b/polished.txt",
          "+1",
        ],
      ]);
    });

    test("gives no files since a commit when the branch hasn't moved from it", async () => {
      const { git, commit } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      const reviewed = await commit("story/accounting/ledger", {
        "ledger.txt": "1\n",
      });

      expect(
        await git.changesSince("story/accounting/ledger", reviewed),
      ).toEqual({ base: reviewed, head: reviewed, files: [] });
    });

    test("leaves out a change the branch made since a commit and then took back", async () => {
      const { git, commit } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      const reviewed = await commit("story/accounting/ledger", {
        "ledger.txt": "1\n",
      });
      await commit("story/accounting/ledger", {
        "ledger.txt": "1\n2\n",
        "polished.txt": "1\n",
      });
      await commit("story/accounting/ledger", { "ledger.txt": "1\n" });

      const changes = await git.changesSince(
        "story/accounting/ledger",
        reviewed,
      );

      expect(changes.files).toEqual([
        textChange("polished.txt", { added: 1, deleted: 0 }),
      ]);
    });

    test("throws for a commit it doesn't have, naming the commit", async () => {
      const { git } = await arrange();
      await git.createBranch("story/accounting/ledger", "main");
      const unknown = "0123456789abcdef0123456789abcdef01234567";

      await expect(
        git.changesSince("story/accounting/ledger", unknown),
      ).rejects.toThrow(unknown);
    });
  },
  GIT_TIMEOUT,
);

describe(
  "HostGit, at the edge",
  () => {
    test("leaves HEAD, the index, and staged, changed and untracked files as they were", async () => {
      const repo = await createScratchRepo();
      const before = await dirty(repo);

      const creation = await new HostGit({ root: repo.path }).createBranch(
        "feature/accounting",
        "main",
      );

      expect(creation).toEqual({ kind: "created" });
      expect(await workingState(repo)).toEqual(before);
    });

    test("renames without touching HEAD, the index, or staged, changed and untracked files, and keeps the branch's reflog", async () => {
      const repo = await createScratchRepo();
      const main = await branchTip(repo, "main");
      const story = await commitFiles(repo, "main", "story/accounting/ledger", {
        "ledger.txt": "1\n",
      });
      const before = await dirty(repo);

      const rename = await new HostGit({ root: repo.path }).renameBranch(
        "story/accounting/ledger",
        "story/accounting/ledger-attempt-1",
      );

      expect(rename).toEqual({ kind: "renamed" });
      expect(await workingState(repo)).toEqual(before);
      // Under its new name, its reflog still goes back to where it was cut.
      expect(
        (
          await repo.git(
            "reflog",
            "show",
            "--format=%H",
            "refs/heads/story/accounting/ledger-attempt-1",
          )
        ).split("\n"),
      ).toEqual([story, story, main]);
    });

    test("merges without touching HEAD, the index, or staged, changed and untracked files", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "feature/accounting", { "a.txt": "1\n" });
      await commitFiles(repo, "main", "main", { "setup.txt": "1\n" });
      const before = await dirty(repo);

      const merge = await new HostGit({ root: repo.path }).mergeBranch(
        "main",
        "feature/accounting",
      );

      expect(merge).toEqual({ kind: "merged" });
      expect(await workingState(repo)).toEqual(before);
    });

    test("signs a merge commit when the user's git config signs commits", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "feature/accounting", { "a.txt": "1\n" });
      await commitFiles(repo, "main", "main", { "setup.txt": "1\n" });
      await signCommits(repo);

      await new HostGit({ root: repo.path }).mergeBranch(
        "main",
        "feature/accounting",
      );

      expect(await signer(repo, "feature/accounting")).toBe(
        "scratch@example.invalid",
      );
    });

    test("signs no merge commit when the user's git config doesn't sign commits", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "feature/accounting", { "a.txt": "1\n" });
      await commitFiles(repo, "main", "main", { "setup.txt": "1\n" });

      await new HostGit({ root: repo.path }).mergeBranch(
        "main",
        "feature/accounting",
      );

      expect(await signer(repo, "feature/accounting")).toBeUndefined();
    });

    test("makes its merge commit as the user's git identity", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "feature/accounting", { "a.txt": "1\n" });
      await commitFiles(repo, "main", "main", { "setup.txt": "1\n" });

      await new HostGit({ root: repo.path }).mergeBranch(
        "main",
        "feature/accounting",
      );

      expect(await identities(repo, "feature/accounting")).toEqual({
        author: "Scratch Repo <scratch@example.invalid>",
        committer: "Scratch Repo <scratch@example.invalid>",
      });
    });

    test("ends a squash commit's message with a trailer that names its story", async () => {
      const repo = await repoWithStoryToSquash();

      await new HostGit({ root: repo.path }).squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(
        await repo.git("log", "-1", "--format=%B", "feature/accounting"),
      ).toBe(
        "feat(report): sum up a drain\n\nSummed up the ledger per story.\n\nDrain-Story: report",
      );
    });

    test("ends a feature review's squash commit with the fixes it lists and a trailer that names its feature", async () => {
      const repo = await repoWithBranchToSquash("feature-review/accounting");

      await new HostGit({ root: repo.path }).squashBranch(
        "feature-review/accounting",
        "feature/accounting",
        FEATURE_REVIEW_SQUASH,
      );

      expect(
        await repo.git("log", "-1", "--format=%B", "feature/accounting"),
      ).toBe(
        "fix(accounting): keep count of tokens\n\n- Kept count of tokens.\n- Named the ledger's file.\n\nDrain-Feature-Review: accounting",
      );
    });

    test("leaves the body out of a squash commit whose summary is empty", async () => {
      const repo = await repoWithBranchToSquash("feature-review/accounting");

      await new HostGit({ root: repo.path }).squashBranch(
        "feature-review/accounting",
        "feature/accounting",
        {
          ...FEATURE_REVIEW_SQUASH,
          subject: "Polish the feature review's findings",
          summary: "",
        },
      );

      expect(
        await repo.git("log", "-1", "--format=%B", "feature/accounting"),
      ).toBe(
        "Polish the feature review's findings\n\nDrain-Feature-Review: accounting",
      );
    });

    test("squashes without touching HEAD, the index, or staged, changed and untracked files", async () => {
      const repo = await repoWithStoryToSquash();
      const before = await dirty(repo);

      const squash = await new HostGit({ root: repo.path }).squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(squash.kind).toBe("squashed");
      expect(await workingState(repo)).toEqual(before);
    });

    test("signs a squash commit when the user's git config signs commits", async () => {
      const repo = await repoWithStoryToSquash();
      await signCommits(repo);

      await new HostGit({ root: repo.path }).squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(await signer(repo, "feature/accounting")).toBe(
        "scratch@example.invalid",
      );
    });

    test("makes a squash commit as the user's git identity, and signs none unless the config does", async () => {
      const repo = await repoWithStoryToSquash();

      await new HostGit({ root: repo.path }).squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(await identities(repo, "feature/accounting")).toEqual({
        author: "Scratch Repo <scratch@example.invalid>",
        committer: "Scratch Repo <scratch@example.invalid>",
      });
      expect(await signer(repo, "feature/accounting")).toBeUndefined();
    });

    test("lists the stories landed on a signed branch when the user's git config shows signatures in logs", async () => {
      const repo = await repoWithStoryToSquash();
      await signCommits(repo);
      await repo.git("config", "log.showSignature", "true");
      const git = new HostGit({ root: repo.path });
      await git.squashBranch(
        "story/accounting/report",
        "feature/accounting",
        REPORT_SQUASH,
      );

      expect(await git.landedStories("feature/accounting", "main")).toEqual([
        { story: "report", summary: "Summed up the ledger per story." },
      ]);
    });

    test("counts the branch checked out in the repo's own folder as checked out", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "feature/accounting", { "a.txt": "1\n" });
      const main = await branchTip(repo, "main");

      const merge = await new HostGit({ root: repo.path }).mergeBranch(
        "feature/accounting",
        "main",
      );

      expect(merge).toEqual({
        kind: "checked-out",
        worktree: await repo.git("rev-parse", "--show-toplevel"),
      });
      expect(await branchTip(repo, "main")).toBe(main);
    });

    test("cuts from the branch it names, not from HEAD", async () => {
      const repo = await createScratchRepo();
      await repo.git("switch", "--quiet", "-c", "spike");
      await repo.git(
        "commit",
        "--quiet",
        "--allow-empty",
        "--message",
        "spike",
      );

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

    test("gives a binary file as binary, with a diff that says it differs", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "story/accounting/ledger", {
        "logo.png": "\u0089PNG\r\n\u001a\n\u0000\u0000",
      });

      const changes = await new HostGit({ root: repo.path }).changes(
        "story/accounting/ledger",
        "main",
      );

      const differs: unknown = expect.stringMatching(
        /^diff --git a\/logo\.png b\/logo\.png\n(?:.*\n)*Binary files \/dev\/null and b\/logo\.png differ\n$/u,
      );
      expect(changes.files).toEqual([
        { kind: "binary", path: "logo.png", diff: differs },
      ]);
    });

    test("gives paths with spaces and letters outside ASCII as they are, each with its own diff", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "story/accounting/ledger", {
        "docs/my notes.md": "notes\n",
        "docs/café.md": "menu\n",
      });

      const changes = await new HostGit({ root: repo.path }).changes(
        "story/accounting/ledger",
        "main",
      );

      // git ends a --- or +++ line with a tab when its path holds a space,
      // so a patch tool can tell where the path ends.
      expect(changes.files.map((file) => [file.path, shapeOf(file)])).toEqual([
        [
          "docs/café.md",
          [
            "diff --git a/docs/café.md b/docs/café.md",
            "--- /dev/null",
            "+++ b/docs/café.md",
            "+menu",
          ],
        ],
        [
          "docs/my notes.md",
          [
            "diff --git a/docs/my notes.md b/docs/my notes.md",
            "--- /dev/null",
            "+++ b/docs/my notes.md\t",
            "+notes",
          ],
        ],
      ]);
    });

    test("gives the same changes whatever the repo's diff settings: no prefix or mnemonic ones, colour, renames or an external diff", async () => {
      const repo = await createScratchRepo();
      await commitFiles(repo, "main", "story/accounting/ledger", {
        "README.md": null,
        "docs/README.md": "# Scratch repo\n",
      });
      await repo.git("config", "diff.noprefix", "true");
      await repo.git("config", "diff.mnemonicPrefix", "true");
      await repo.git("config", "color.diff", "always");
      await repo.git("config", "diff.renames", "copies");
      await repo.git("config", "diff.external", "drain-no-such-diff");

      const changes = await new HostGit({ root: repo.path }).changes(
        "story/accounting/ledger",
        "main",
      );

      expect(
        changes.files.map((file) => [file.kind, file.path, shapeOf(file)]),
      ).toEqual([
        [
          "text",
          "README.md",
          [
            "diff --git a/README.md b/README.md",
            "--- a/README.md",
            "+++ /dev/null",
            "-# Scratch repo",
          ],
        ],
        [
          "text",
          "docs/README.md",
          [
            "diff --git a/docs/README.md b/docs/README.md",
            "--- /dev/null",
            "+++ b/docs/README.md",
            "+# Scratch repo",
          ],
        ],
      ]);
      expect(changes.files.map(({ diff }) => diff).join("")).not.toContain(
        "\u001b",
      );
    });
  },
  GIT_TIMEOUT,
);

/** A text file a branch changed, with any diff. */
function textChange(
  file: string,
  { added, deleted }: { readonly added: number; readonly deleted: number },
): unknown {
  const anyDiff: unknown = expect.any(String);
  return { kind: "text", path: file, added, deleted, diff: anyDiff };
}

/**
 * A diff's `diff --git` line, its `---` and `+++` lines and its `-` and `+`
 * lines: what every git's diff of a file holds.
 */
function shapeOf({ diff }: ChangedFile): readonly string[] {
  return diff.split("\n").filter((line) => /^(?:diff --git |[-+])/u.test(line));
}

/**
 * Commits files on a branch through the scratch repo's working tree, deleting
 * each file given as null, then checks the base branch out again.
 */
async function commitFiles(
  repo: ScratchRepo,
  base: string,
  branch: string,
  files: Readonly<Record<string, string | null>>,
): Promise<string> {
  const exists = (await branchTip(repo, branch)) !== undefined;
  await repo.git(
    "switch",
    "--quiet",
    ...(exists ? [branch] : ["--create", branch, base]),
  );
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(repo.path, ...file.split("/"));
    if (text === null) {
      await rm(target);
      continue;
    }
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

/** Every file in a commit, with its text exactly as stored. */
async function filesAt(
  repo: ScratchRepo,
  commit: string,
): Promise<Record<string, string>> {
  const names = (
    await repo.git("ls-tree", "-r", "-z", "--name-only", commit)
  ).split("\0");
  const files: Record<string, string> = {};
  for (const name of names.filter(Boolean)) {
    const { stdout } = await promisify(execFile)(
      "git",
      ["cat-file", "blob", `${commit}:${name}`],
      { cwd: repo.path },
    );
    files[name] = stdout;
  }
  return files;
}

async function branchTip(
  repo: ScratchRepo,
  branch: string,
): Promise<string | undefined> {
  return repo
    .git("rev-parse", "--verify", "--quiet", `refs/heads/${branch}`)
    .catch(() => undefined);
}

/**
 * A scratch repo with a feature branch, and a report story's branch cut from
 * it with one commit, ready to squash.
 */
function repoWithStoryToSquash(): Promise<ScratchRepo> {
  return repoWithBranchToSquash("story/accounting/report");
}

/**
 * A scratch repo with a feature branch, and this branch cut from it with one
 * commit, ready to squash.
 */
async function repoWithBranchToSquash(branch: string): Promise<ScratchRepo> {
  const repo = await createScratchRepo();
  await commitFiles(repo, "main", "feature/accounting", { "a.txt": "1\n" });
  await repo.git("branch", branch, "feature/accounting");
  await commitFiles(repo, "main", branch, { "report.txt": "1\n" });
  return repo;
}

/**
 * Has the repo's git config sign every commit with a new SSH key, and trust
 * that key's signatures for the repo's identity. Git has signed with SSH keys
 * since 2.34, and every system that drain runs on has ssh-keygen.
 */
async function signCommits(repo: ScratchRepo): Promise<void> {
  const keys = await tempFolder("drain-key-");
  const key = path.join(keys, "id_ed25519");
  await promisify(execFile)("ssh-keygen", [
    "-q",
    "-t",
    "ed25519",
    "-N",
    "",
    "-C",
    "scratch@example.invalid",
    "-f",
    key,
  ]);
  const publicKey = (await readFile(`${key}.pub`, "utf8")).trim();
  const allowedSigners = path.join(keys, "allowed_signers");
  await writeFile(allowedSigners, `scratch@example.invalid ${publicKey}\n`);
  await repo.git("config", "gpg.format", "ssh");
  await repo.git("config", "user.signingKey", key);
  await repo.git("config", "gpg.ssh.allowedSignersFile", allowedSigners);
  await repo.git("config", "commit.gpgSign", "true");
}

/**
 * Who signed a commit, as the repo's trusted keys name them, or undefined if
 * no one did.
 */
async function signer(
  repo: ScratchRepo,
  commit: string,
): Promise<string | undefined> {
  const [status, name] = (
    await repo.git("log", "-1", "--format=%G?%x00%GS", commit)
  ).split("\0");
  if (status === "N") return undefined;
  expect(status, "a good signature").toBe("G");
  return name;
}

/** A commit's author and committer, each as `Name <email>`. */
async function identities(
  repo: ScratchRepo,
  commit: string,
): Promise<{ author: string; committer: string }> {
  const [author = "", committer = ""] = (
    await repo.git("log", "-1", "--format=%an <%ae>%x00%cn <%ce>", commit)
  ).split("\0");
  return { author, committer };
}

/**
 * Stages a new file, changes a tracked one and adds an untracked one, as a
 * person at work might, and returns the working state that leaves.
 */
async function dirty(repo: ScratchRepo): Promise<unknown> {
  await writeFile(path.join(repo.path, "staged.txt"), "staged\n");
  await repo.git("add", "staged.txt");
  await writeFile(path.join(repo.path, "README.md"), "# Changed\n");
  await writeFile(path.join(repo.path, "untracked.txt"), "untracked\n");
  return workingState(repo);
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
