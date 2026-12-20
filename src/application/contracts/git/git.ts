import type { Changes } from "../../../domain/review/changes/changes.ts";
import type { SquashCommit } from "../../../domain/delivery/squash-commit/squash-commit.ts";
import type { BranchCreation } from "./types/branch-creation.ts";
import type { BranchMerge } from "./types/branch-merge.ts";
import type { BranchRename } from "./types/branch-rename.ts";
import type { BranchSquash } from "./types/branch-squash.ts";
import type { LandedStory } from "./types/landed-story.ts";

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
   * Renames the local branch `branch`, which must exist, to `to`, keeping
   * its tip and its reflog.
   */
  readonly renameBranch: (branch: string, to: string) => Promise<BranchRename>;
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
  /**
   * The stories whose squash commits are on the local branch `branch` and
   * not on the local branch `base`, oldest first. Both must exist.
   */
  readonly landedStories: (
    branch: string,
    base: string,
  ) => Promise<readonly LandedStory[]>;
  /**
   * The changes on the local branch `branch` since it left the local branch
   * `base`: from their merge-base to `branch`'s tip, as `git diff
   * base...branch` gives them. Both must exist.
   */
  readonly changes: (branch: string, base: string) => Promise<Changes>;
  /**
   * The changes on the local branch `branch` since `commit`, one of its
   * commits: from `commit`, the changes' base, to `branch`'s tip, as `git diff
   * commit branch` gives them. A re-review reviews these. Both must exist.
   */
  readonly changesSince: (branch: string, commit: string) => Promise<Changes>;
};
