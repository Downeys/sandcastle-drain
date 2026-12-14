/** What came of squashing a branch onto another as one commit. */
export type BranchSquash =
  | {
      readonly kind: "squashed";
      /** The new commit, which the branch squashed onto now points at. */
      readonly commit: string;
    }
  /**
   * The branch to squash onto has moved since the other was cut from it, so
   * the squash would undo its new commits. It's left as it was.
   */
  | { readonly kind: "diverged" }
  /**
   * A worktree has the branch to squash onto checked out, so it's left as it
   * was: moving it would leave that worktree's files and index behind.
   */
  | { readonly kind: "checked-out"; readonly worktree: string };
