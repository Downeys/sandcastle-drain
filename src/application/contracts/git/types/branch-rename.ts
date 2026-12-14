/** What came of renaming a branch. */
export type BranchRename =
  | { readonly kind: "renamed" }
  /** A branch has the new name already, and both are left as they were. */
  | { readonly kind: "exists" }
  /**
   * A worktree has the branch checked out, so it's left as it was: renaming
   * it would change what that worktree has checked out.
   */
  | { readonly kind: "checked-out"; readonly worktree: string };
