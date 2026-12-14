import type { BranchCreation } from "./types/branch-creation.ts";
import type { BranchMerge } from "./types/branch-merge.ts";

/** The target repo's git, on the host (ADR 0002's git gateway). */
export type Git = {
  /**
   * Cuts `branch` from the tip of the local branch `from`, unless `branch`
   * is there already. One call checks and cuts, so nothing can come between.
   */
  readonly createBranch: (
    branch: string,
    from: string,
  ) => Promise<BranchCreation>;
  /**
   * Merges the local branch `from` into the local branch `into`, which must
   * exist, without checking either out.
   */
  readonly mergeBranch: (from: string, into: string) => Promise<BranchMerge>;
};
