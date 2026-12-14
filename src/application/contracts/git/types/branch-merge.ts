/** What came of merging one branch into another. */
export type BranchMerge =
  /** The branch already held the other, and is left as it was. */
  | { readonly kind: "up-to-date" }
  /** The branch had nothing of its own, and now points where the other does. */
  | { readonly kind: "fast-forwarded" }
  /** Both had moved, and the branch gained a merge commit. */
  | { readonly kind: "merged" }
  /** The merge conflicts in these files, and the branch is left as it was. */
  | { readonly kind: "conflict"; readonly files: readonly string[] }
  /** The branch to merge in, such as main, isn't there. */
  | { readonly kind: "missing-base" }
  /**
   * A worktree has the branch checked out, so it's left as it was: moving it
   * would leave that worktree's files and index behind.
   */
  | { readonly kind: "checked-out"; readonly worktree: string };
