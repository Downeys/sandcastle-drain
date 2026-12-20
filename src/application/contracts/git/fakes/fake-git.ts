import type { Changes } from "../../../../domain/review/changes/changes.ts";
import type { ChangedFile } from "../../../../domain/review/changes/types/changed-file.ts";
import type { SquashCommit } from "../../../../domain/delivery/squash-commit/squash-commit.ts";
import type { Git } from "../git.ts";
import type { BranchCreation } from "../types/branch-creation.ts";
import type { BranchMerge } from "../types/branch-merge.ts";
import type { BranchRename } from "../types/branch-rename.ts";
import type { BranchSquash } from "../types/branch-squash.ts";
import type { LandedStory } from "../types/landed-story.ts";

/** A commit as the fake holds it. */
type FakeCommit = {
  readonly parents: readonly string[];
  /** Every file in the commit's tree: its path, with `/`, and its text. */
  readonly files: Readonly<Record<string, string>>;
  readonly message: string;
  /** For a squash commit, what it was made from. */
  readonly squash?: SquashCommit;
};

/**
 * A git that holds its history in memory: commits with their files, and the
 * branches that point at them. A test arranges it with `commit`, and looks at
 * it with `tipOf` and `commitOf`.
 */
export class FakeGit implements Git {
  readonly #base: string;
  readonly #commits = new Map<string, FakeCommit>();
  readonly #tips = new Map<string, string>();
  /** The worktree that has each checked-out branch, by the branch's name. */
  readonly #worktrees = new Map<string, string>();

  /**
   * A repo whose base branch, `main` unless the test names another, holds one
   * commit, as a scratch repo's does.
   */
  constructor({ base = "main" }: { readonly base?: string } = {}) {
    this.#base = base;
    this.#tips.set(
      base,
      this.#add({
        parents: [],
        files: { "README.md": "# Scratch repo\n" },
        message: "chore: start the scratch repo",
      }),
    );
  }

  readonly createBranch = async (
    branch: string,
    from: string,
  ): Promise<BranchCreation> => {
    if (this.#tips.has(branch)) return { kind: "exists" };
    const tip = this.#tips.get(from);
    if (tip === undefined) return { kind: "missing-base" };
    this.#tips.set(branch, tip);
    return { kind: "created" };
  };

  readonly mergeBranch = async (
    from: string,
    into: string,
  ): Promise<BranchMerge> => {
    const worktree = this.#worktrees.get(into);
    if (worktree !== undefined) return { kind: "checked-out", worktree };
    const fromTip = this.#tips.get(from);
    if (fromTip === undefined) return { kind: "missing-base" };
    const intoTip = this.#tipOf(into);
    if (this.#ancestors(intoTip).has(fromTip)) return { kind: "up-to-date" };
    if (this.#ancestors(fromTip).has(intoTip)) {
      this.#tips.set(into, fromTip);
      return { kind: "fast-forwarded" };
    }
    const merged = mergeFiles(
      this.#commitOf(this.#mergeBase(intoTip, fromTip)).files,
      this.#commitOf(intoTip).files,
      this.#commitOf(fromTip).files,
    );
    if (merged.kind === "conflict") return merged;
    this.#tips.set(
      into,
      this.#add({
        parents: [intoTip, fromTip],
        files: merged.files,
        message: `Merge branch '${from}' into ${into}`,
      }),
    );
    return { kind: "merged" };
  };

  readonly renameBranch = async (
    branch: string,
    to: string,
  ): Promise<BranchRename> => {
    const worktree = this.#worktrees.get(branch);
    if (worktree !== undefined) return { kind: "checked-out", worktree };
    if (this.#tips.has(to)) return { kind: "exists" };
    this.#tips.set(to, this.#tipOf(branch));
    this.#tips.delete(branch);
    return { kind: "renamed" };
  };

  readonly squashBranch = async (
    branch: string,
    onto: string,
    squash: SquashCommit,
  ): Promise<BranchSquash> => {
    const worktree = this.#worktrees.get(onto);
    if (worktree !== undefined) return { kind: "checked-out", worktree };
    const ontoTip = this.#tipOf(onto);
    const branchTip = this.#tipOf(branch);
    if (!this.#ancestors(branchTip).has(ontoTip)) return { kind: "diverged" };
    const commit = this.#add({
      parents: [ontoTip],
      files: this.#commitOf(branchTip).files,
      message: [squash.subject, squash.summary].filter(Boolean).join("\n\n"),
      squash,
    });
    this.#tips.set(onto, commit);
    return { kind: "squashed", commit };
  };

  readonly landedStories = async (
    branch: string,
    base: string,
  ): Promise<readonly LandedStory[]> => {
    // Down the branch's own line of commits, as `git log --first-parent`
    // walks it, until a commit the base holds too.
    const onBase = this.#ancestors(this.#tipOf(base));
    const landed: LandedStory[] = [];
    let next: string | undefined = this.#tipOf(branch);
    while (next !== undefined && !onBase.has(next)) {
      const { parents, squash } = this.#commitOf(next);
      if (squash?.kind === "story") {
        landed.push({ story: squash.story, summary: squash.summary });
      }
      next = parents[0];
    }
    return landed.toReversed();
  };

  readonly changes = async (branch: string, base: string): Promise<Changes> => {
    const head = this.#tipOf(branch);
    return this.#between(this.#mergeBase(head, this.#tipOf(base)), head);
  };

  readonly changesSince = async (
    branch: string,
    commit: string,
  ): Promise<Changes> => this.#between(commit, this.#tipOf(branch));

  /**
   * Commits these files on top of a branch, after cutting the branch from the
   * base branch if it's missing, and deletes each file given as null. Returns
   * the new commit.
   */
  readonly commit = (
    branch: string,
    files: Readonly<Record<string, string | null>>,
    message = `Change ${Object.keys(files).join(", ")}`,
  ): string => {
    const parent = this.#tips.get(branch) ?? this.#tipOf(this.#base);
    const tree: Record<string, string> = { ...this.#commitOf(parent).files };
    for (const [file, text] of Object.entries(files)) {
      if (text === null) delete tree[file];
      else tree[file] = text;
    }
    const commit = this.#add({ parents: [parent], files: tree, message });
    this.#tips.set(branch, commit);
    return commit;
  };

  /** Has a worktree at `worktree` check the branch out, as a person might. */
  readonly checkOut = (branch: string, worktree: string): void => {
    this.#worktrees.set(branch, worktree);
  };

  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf = (branch: string): string | undefined =>
    this.#tips.get(branch);

  /** A commit, or undefined if there's no such commit. */
  readonly commitOf = (commit: string): FakeCommit | undefined =>
    this.#commits.get(commit);

  /**
   * The best common ancestor of two commits: one that no other common
   * ancestor descends from. Unrelated histories have none, and git refuses
   * to merge them.
   */
  #mergeBase(ours: string, theirs: string): string {
    const theirAncestors = this.#ancestors(theirs);
    const common = [...this.#ancestors(ours)].filter((commit) =>
      theirAncestors.has(commit),
    );
    const best = common.find((candidate) =>
      common.every(
        (other) =>
          other === candidate || !this.#ancestors(other).has(candidate),
      ),
    );
    if (best === undefined) {
      throw new Error(`${ours} and ${theirs} have no history in common.`);
    }
    return best;
  }

  /** The changes from the commit `from` to the commit `head`. */
  #between(from: string, head: string): Changes {
    const was = this.#commitOf(from).files;
    const now = this.#commitOf(head).files;
    const paths = new Set([...Object.keys(was), ...Object.keys(now)]);
    return {
      base: from,
      head,
      files: [...paths]
        .toSorted()
        .filter((file) => was[file] !== now[file])
        .map((file) => changedFile(file, was[file], now[file])),
    };
  }

  /** A commit and every commit it descends from. */
  #ancestors(commit: string): Set<string> {
    const seen = new Set<string>();
    const pending = [commit];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      pending.push(...this.#commitOf(next).parents);
    }
    return seen;
  }

  #add(commit: FakeCommit): string {
    const id = `c${this.#commits.size}`;
    this.#commits.set(id, commit);
    return id;
  }

  #tipOf(branch: string): string {
    const tip = this.#tips.get(branch);
    if (tip === undefined) throw new Error(`The fake git has no ${branch}.`);
    return tip;
  }

  #commitOf(commit: string): FakeCommit {
    const found = this.#commits.get(commit);
    if (found === undefined) {
      throw new Error(`The fake git has no commit ${commit}.`);
    }
    return found;
  }
}

type Files = Readonly<Record<string, string>>;

/**
 * A file as it was and as it is now, either missing, as git diffs it: the
 * lines between the ones both texts start and end with, as `-` and then `+`
 * lines. A text holds no binary file.
 */
function changedFile(
  file: string,
  was: string | undefined,
  now: string | undefined,
): ChangedFile {
  const before = linesOf(was);
  const after = linesOf(now);
  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start += 1;
  }
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before.at(-1 - end) === after.at(-1 - end)
  ) {
    end += 1;
  }
  const deleted = before.slice(start, before.length - end);
  const added = after.slice(start, after.length - end);
  const diff = [
    `diff --git a/${file} b/${file}`,
    was === undefined ? "--- /dev/null" : `--- a/${file}`,
    now === undefined ? "+++ /dev/null" : `+++ b/${file}`,
    ...deleted.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ];
  return {
    kind: "text",
    path: file,
    added: added.length,
    deleted: deleted.length,
    diff: `${diff.join("\n")}\n`,
  };
}

/** A text's lines, none for a missing file. */
function linesOf(text: string | undefined): readonly string[] {
  if (text === undefined || text === "") return [];
  return text.replace(/\n$/u, "").split("\n");
}

/**
 * A three-way merge of whole files. Where git merges a file's lines, this
 * merges only files that one side left as they were: a file that both sides
 * changed, in different ways, conflicts.
 */
function mergeFiles(
  base: Files,
  ours: Files,
  theirs: Files,
):
  | { readonly kind: "clean"; readonly files: Files }
  | { readonly kind: "conflict"; readonly files: readonly string[] } {
  const files: Record<string, string> = {};
  const conflicts: string[] = [];
  const paths = new Set([base, ours, theirs].flatMap(Object.keys));
  for (const file of [...paths].toSorted()) {
    const [was, mine, yours] = [base[file], ours[file], theirs[file]];
    let text: string | undefined;
    if (mine === yours || yours === was) text = mine;
    else if (mine === was) text = yours;
    else {
      conflicts.push(file);
      continue;
    }
    if (text !== undefined) files[file] = text;
  }
  return conflicts.length === 0
    ? { kind: "clean", files }
    : { kind: "conflict", files: conflicts };
}
