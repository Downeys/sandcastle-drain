import type { SquashCommit } from "../../domain/delivery/squash-commit/squash-commit.ts";
import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";
import type { Git } from "../contracts/git/git.ts";

/**
 * Lands a branch on the branch `onto` as one squash commit (GLOSSARY.md,
 * ADR 0006): a drained story's work, or the feature review's polish. Gives
 * back why it needs a human when `onto` moved since the branch was cut from
 * it, or a worktree has `onto` checked out.
 */
export async function landSquashCommit(
  branch: string,
  onto: string,
  commit: SquashCommit,
  git: Git,
): Promise<{ readonly kind: "landed" } | NeedsHuman> {
  const what = commit.kind === "story" ? "its work" : "its polish";
  const squash = await git.squashBranch(branch, onto, commit);
  switch (squash.kind) {
    case "squashed":
      return { kind: "landed" };
    case "diverged":
      return {
        kind: "needs-human",
        reason: `${what} didn't land: ${onto} moved while it ran`,
      };
    case "checked-out":
      return {
        kind: "needs-human",
        reason: `${what} didn't land: ${onto} is checked out in ${squash.worktree}`,
      };
    default:
      throw new Error(
        `A branch squash of an unknown kind: ${JSON.stringify(squash satisfies never)}`,
      );
  }
}
