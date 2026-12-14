import type { Git } from "../git.ts";
import type { BranchCreation } from "../types/branch-creation.ts";

/** A commit as the fake holds it. */
type FakeCommit = {
  readonly parents: readonly string[];
  /** Every file in the commit's tree: its path, with `/`, and its text. */
  readonly files: Readonly<Record<string, string>>;
  readonly message: string;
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

  /**
   * Commits these files on top of a branch, after cutting the branch from the
   * base branch if it's missing. Returns the new commit.
   */
  readonly commit = (
    branch: string,
    files: Readonly<Record<string, string>>,
    message = `Change ${Object.keys(files).join(", ")}`,
  ): string => {
    const parent = this.#tips.get(branch) ?? this.#tipOf(this.#base);
    const commit = this.#add({
      parents: [parent],
      files: { ...this.#commitOf(parent).files, ...files },
      message,
    });
    this.#tips.set(branch, commit);
    return commit;
  };

  /** The commit a branch points at, or undefined if there's no such branch. */
  readonly tipOf = (branch: string): string | undefined =>
    this.#tips.get(branch);

  /** A commit, or undefined if there's no such commit. */
  readonly commitOf = (commit: string): FakeCommit | undefined =>
    this.#commits.get(commit);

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
