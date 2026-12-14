import type { SquashCommit } from "../../../domain/squash-commit/squash-commit.ts";
import type { BranchCreation } from "./types/branch-creation.ts";
import type { BranchMerge } from "./types/branch-merge.ts";
import type { BranchSquash } from "./types/branch-squash.ts";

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
  /**
   * Lands the work of the local branch `branch`, which was cut from `onto`,
   * on `onto` as one squash commit with `branch`'s files. Neither is checked
   * out, and `branch` stays as it was.
   */
  readonly squashBranch: (
    branch: string,
    onto: string,
    commit: SquashCommit,
  ) => Promise<BranchSquash>;
};
