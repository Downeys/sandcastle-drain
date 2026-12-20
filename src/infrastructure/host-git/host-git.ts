import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Git } from "../../application/contracts/git/git.ts";
import type { BranchCreation } from "../../application/contracts/git/types/branch-creation.ts";
import type { BranchMerge } from "../../application/contracts/git/types/branch-merge.ts";
import type { BranchRename } from "../../application/contracts/git/types/branch-rename.ts";
import type { BranchSquash } from "../../application/contracts/git/types/branch-squash.ts";
import type { LandedStory } from "../../application/contracts/git/types/landed-story.ts";
import type { Changes } from "../../domain/review/changes/changes.ts";
import type { ChangedFile } from "../../domain/review/changes/types/changed-file.ts";
import type { SquashCommit } from "../../domain/delivery/squash-commit/squash-commit.ts";

const run = promisify(execFile);

/**
 * The most a git command may print, in bytes. A branch's patch can be large,
 * such as one that changed a lockfile, and this stays well under the most a
 * JavaScript string holds.
 */
const MAX_OUTPUT = 256 * 1024 * 1024;

/**
 * A `git diff` that gives the same files whatever the user's config says: no
 * colour, external diff, text conversion or renames, every path from the
 * repo's root, and paths as they are.
 */
const DIFF = [
  "-c",
  "core.quotePath=false",
  "diff",
  "--no-color",
  "--no-ext-diff",
  "--no-textconv",
  "--no-renames",
  "--no-relative",
];

/**
 * The trailer that ends a squash commit's message and names its story, so a
 * later drain can tell which stories have landed (ADR 0006).
 */
const STORY_TRAILER = "Drain-Story";

/**
 * The trailer that ends the feature review's squash commit and names its
 * feature (ADR 0006). A later drain lists no story for it.
 */
const FEATURE_REVIEW_TRAILER = "Drain-Feature-Review";

/**
 * The target repo's git on the host. It runs the `git` command without a
 * shell, and reads only exit codes and stdout: git's messages on stderr
 * depend on the host's language.
 */
export class HostGit implements Git {
  readonly #root: string;

  constructor({ root }: { readonly root: string }) {
    this.#root = root;
  }

  readonly createBranch = async (
    branch: string,
    from: string,
  ): Promise<BranchCreation> => {
    if (await this.#hasBranch(branch)) return { kind: "exists" };
    if (!(await this.#hasBranch(from))) return { kind: "missing-base" };
    // A full ref, so git never takes a tag or origin's branch for `from`.
    await this.#git("branch", "--no-track", branch, `refs/heads/${from}`);
    return { kind: "created" };
  };

  readonly mergeBranch = async (
    from: string,
    into: string,
  ): Promise<BranchMerge> => {
    const worktree = await this.#worktreeOf(into);
    if (worktree !== undefined) return { kind: "checked-out", worktree };
    if (!(await this.#hasBranch(from))) return { kind: "missing-base" };
    const fromRef = `refs/heads/${from}`;
    const intoRef = `refs/heads/${into}`;
    if (await this.#holds(intoRef, fromRef)) return { kind: "up-to-date" };
    const fromTip = await this.#tipOf(fromRef);
    const intoTip = await this.#tipOf(intoRef);
    if (await this.#holds(fromTip, intoTip)) {
      await this.#move(intoRef, fromTip, intoTip, `fast-forward to ${from}`);
      return { kind: "fast-forwarded" };
    }
    const merged = await this.#mergeTree(intoTip, fromTip);
    if (merged.kind === "conflict") return merged;
    const commit = await this.#commitTree(
      merged.tree,
      [intoTip, fromTip],
      `Merge branch '${from}' into ${into}\n`,
    );
    await this.#move(intoRef, commit, intoTip, `merge ${from}`);
    return { kind: "merged" };
  };

  readonly renameBranch = async (
    branch: string,
    to: string,
  ): Promise<BranchRename> => {
    const worktree = await this.#worktreeOf(branch);
    if (worktree !== undefined) return { kind: "checked-out", worktree };
    if (await this.#hasBranch(to)) return { kind: "exists" };
    // `branch -m` moves the branch's reflog with it, and runs no hook.
    await this.#git("branch", "-m", branch, to);
    return { kind: "renamed" };
  };

  readonly squashBranch = async (
    branch: string,
    onto: string,
    squash: SquashCommit,
  ): Promise<BranchSquash> => {
    const worktree = await this.#worktreeOf(onto);
    if (worktree !== undefined) return { kind: "checked-out", worktree };
    const ontoRef = `refs/heads/${onto}`;
    const ontoTip = await this.#tipOf(ontoRef);
    const branchTip = await this.#tipOf(`refs/heads/${branch}`);
    if (!(await this.#holds(branchTip, ontoTip))) return { kind: "diverged" };
    const { trailer, landed } = landing(squash);
    const commit = await this.#commitTree(
      `${branchTip}^{tree}`,
      [ontoTip],
      `${[squash.subject, squash.summary, trailer].filter(Boolean).join("\n\n")}\n`,
    );
    await this.#move(ontoRef, commit, ontoTip, `land ${landed}`);
    return { kind: "squashed", commit };
  };

  readonly landedStories = async (
    branch: string,
    base: string,
  ): Promise<readonly LandedStory[]> => {
    // One record per commit on the branch's own line, oldest first: the story
    // trailer's value, then the raw message. A user who sets
    // log.showSignature would get signature checks in the output without
    // --no-show-signature.
    const log = await this.#git(
      "log",
      "--no-show-signature",
      "--first-parent",
      "--no-merges",
      "--reverse",
      "-z",
      `--format=%(trailers:key=${STORY_TRAILER},valueonly)%x1f%B`,
      `refs/heads/${base}..refs/heads/${branch}`,
      "--",
    );
    return log
      .split("\0")
      .map((record) => record.split("\x1f"))
      .flatMap(([trailer = "", message = ""]) => {
        const [story = ""] = trailer.split("\n");
        return story === "" ? [] : [{ story, summary: summaryOf(message) }];
      });
  };

  readonly changes = async (branch: string, base: string): Promise<Changes> => {
    const head = await this.#tipOf(`refs/heads/${branch}`);
    const baseTip = await this.#tipOf(`refs/heads/${base}`);
    const from = (await this.#git("merge-base", head, baseTip)).trim();
    return this.#diff(from, head);
  };

  readonly changesSince = async (
    branch: string,
    commit: string,
  ): Promise<Changes> => {
    const head = await this.#tipOf(`refs/heads/${branch}`);
    return this.#diff(await this.#tipOf(commit), head);
  };

  /** The changes from the commit `from` to the commit `head`. */
  async #diff(from: string, head: string): Promise<Changes> {
    // Both diffs list the same files in the same order, so each count pairs
    // with its file's patch by index. The patch's prefixes are git's
    // defaults, whatever diff.noprefix and diff.mnemonicPrefix say.
    const counts = (
      await this.#git(...DIFF, "-z", "--numstat", from, head, "--")
    )
      .split("\0")
      .filter(Boolean);
    const patches = (
      await this.#git(
        ...DIFF,
        "--src-prefix=a/",
        "--dst-prefix=b/",
        from,
        head,
        "--",
      )
    )
      .split(/^(?=diff --git )/mu)
      .filter(Boolean);
    if (patches.length !== counts.length) {
      throw new Error(
        `git diff gave ${counts.length} files' counts but ${patches.length} files' patches from ${from} to ${head}.`,
      );
    }
    return {
      base: from,
      head,
      files: counts.map((count, index) =>
        changedFile(count, patches[index] ?? ""),
      ),
    };
  }

  /**
   * The tree of a merge of two commits, or the files that conflict, made
   * without a working tree or an index. `merge-tree --write-tree` arrived in
   * git 2.38.
   */
  async #mergeTree(
    ours: string,
    theirs: string,
  ): Promise<
    | { readonly kind: "clean"; readonly tree: string }
    | { readonly kind: "conflict"; readonly files: readonly string[] }
  > {
    const args = [
      "merge-tree",
      "--write-tree",
      "--no-messages",
      "--name-only",
      "-z",
      ours,
      theirs,
    ];
    try {
      const [tree = ""] = (await this.#git(...args)).split("\0");
      return { kind: "clean", tree: tree.trim() };
    } catch (error) {
      // merge-tree exits 1 when the merge conflicts. It prints the tree with
      // the conflicts in it, then each conflicting file once.
      if (exitCode(error) === 1) {
        const [, ...files] = stdoutOf(error).split("\0");
        return { kind: "conflict", files: files.filter(Boolean).toSorted() };
      }
      // Before 2.38, merge-tree took three trees, and exits 129 with its usage
      // for these arguments.
      if (exitCode(error) === 129) {
        throw new Error(
          "drain merges branches with `git merge-tree --write-tree`, which needs git 2.38 or later.",
          { cause: error },
        );
      }
      throw error;
    }
  }

  /**
   * A new commit of a tree, made as the user's git identity, with its message
   * read from stdin. It's signed whenever the user's git config signs
   * commits: `commit-tree` ignores `commit.gpgSign`, which `git commit`
   * honours, so it gets `-S` itself.
   */
  async #commitTree(
    tree: string,
    parents: readonly string[],
    message: string,
  ): Promise<string> {
    const args = [
      "commit-tree",
      tree,
      ...parents.flatMap((parent) => ["-p", parent]),
      ...((await this.#signsCommits()) ? ["-S"] : []),
    ];
    return (await this.#gitWithInput(message, ...args)).trim();
  }

  /** Whether the user's git config signs commits. */
  async #signsCommits(): Promise<boolean> {
    try {
      const value = await this.#git(
        "config",
        "--type=bool",
        "--get",
        "commit.gpgSign",
      );
      return value.trim() === "true";
    } catch (error) {
      // git config exits 1 when the setting isn't there.
      if (exitCode(error) === 1) return false;
      throw error;
    }
  }

  /**
   * The worktree that has a branch checked out, as git lists it, or undefined
   * if none has. A worktree whose folder is gone still counts until git
   * prunes it, as it does for git.
   */
  async #worktreeOf(branch: string): Promise<string | undefined> {
    const fields = (
      await this.#git("worktree", "list", "--porcelain", "-z")
    ).split("\0");
    let worktree: string | undefined;
    for (const field of fields) {
      if (field.startsWith("worktree ")) {
        worktree = field.slice("worktree ".length);
      } else if (field === `branch refs/heads/${branch}`) {
        return worktree;
      }
    }
    return undefined;
  }

  async #tipOf(ref: string): Promise<string> {
    return (await this.#git("rev-parse", "--verify", `${ref}^{commit}`)).trim();
  }

  /**
   * Points a branch at a new commit, only if it still points at `old`, and
   * says why in its reflog.
   */
  async #move(
    ref: string,
    commit: string,
    old: string,
    reason: string,
  ): Promise<void> {
    await this.#git("update-ref", "-m", `drain: ${reason}`, ref, commit, old);
  }

  #hasBranch(branch: string): Promise<boolean> {
    // show-ref exits 1 when the ref isn't there.
    return this.#asks(
      "show-ref",
      "--verify",
      "--quiet",
      `refs/heads/${branch}`,
    );
  }

  /** Whether the commit `descendant` holds `ancestor`, or is it. */
  #holds(descendant: string, ancestor: string): Promise<boolean> {
    return this.#asks("merge-base", "--is-ancestor", ancestor, descendant);
  }

  /**
   * Runs a git command that answers with its exit code: true for 0, false
   * for 1. Any other exit means git failed, and throws.
   */
  async #asks(...args: string[]): Promise<boolean> {
    try {
      await this.#git(...args);
      return true;
    } catch (error) {
      if (exitCode(error) === 1) return false;
      throw error;
    }
  }

  async #git(...args: string[]): Promise<string> {
    const { stdout } = await run("git", args, {
      cwd: this.#root,
      maxBuffer: MAX_OUTPUT,
    });
    return stdout;
  }

  /** Runs git with `input` on its stdin. */
  async #gitWithInput(input: string, ...args: string[]): Promise<string> {
    const running = run("git", args, { cwd: this.#root });
    running.child.stdin?.end(input);
    const { stdout } = await running;
    return stdout;
  }
}

function exitCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

/**
 * A file's change from its `--numstat -z` record, `<added>\t<deleted>\t<path>`,
 * where git counts a binary file's lines as `-`, and its patch.
 */
function changedFile(count: string, diff: string): ChangedFile {
  const [added = "", deleted = "", ...path] = count.split("\t");
  const file = path.join("\t");
  if (added === "-") return { kind: "binary", path: file, diff };
  return {
    kind: "text",
    path: file,
    added: Number(added),
    deleted: Number(deleted),
    diff,
  };
}

/**
 * The trailer that ends a squash commit's message, and what it lands, for
 * the reflog.
 */
function landing(squash: SquashCommit): {
  readonly trailer: string;
  readonly landed: string;
} {
  switch (squash.kind) {
    case "story":
      return {
        trailer: `${STORY_TRAILER}: ${squash.story}`,
        landed: squash.story,
      };
    case "feature-review":
      return {
        trailer: `${FEATURE_REVIEW_TRAILER}: ${squash.feature}`,
        landed: `the feature review of ${squash.feature}`,
      };
    default:
      throw new Error(
        `A squash commit of an unknown kind: ${JSON.stringify(squash satisfies never)}`,
      );
  }
}

/**
 * The summary in a squash commit's message: the paragraphs between the
 * subject and the trailer.
 */
function summaryOf(message: string): string {
  const text = message.trimEnd();
  const afterSubject = text.indexOf("\n\n");
  const beforeTrailer = text.lastIndexOf("\n\n");
  return afterSubject === -1 || beforeTrailer <= afterSubject
    ? ""
    : text.slice(afterSubject + 2, beforeTrailer);
}

/** What a failed git command printed on stdout. */
function stdoutOf(error: unknown): string {
  const stdout: unknown =
    error instanceof Error ? Reflect.get(error, "stdout") : undefined;
  return typeof stdout === "string" ? stdout : "";
}
