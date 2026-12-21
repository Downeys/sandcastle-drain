import type { Git } from "../contracts/git/git.ts";
import { keepEarlierAttempt } from "../keep-earlier-attempt/keep-earlier-attempt.ts";

/**
 * Cuts a branch from the branch `from`, first keeping one an earlier drain
 * left as its first free attempt name (ADR 0006), unless a worktree has it
 * checked out.
 */
export async function cutBranch(
  branch: string,
  from: string,
  git: Git,
): Promise<
  | { readonly kind: "cut"; readonly keptAs?: string }
  | { readonly kind: "checked-out"; readonly worktree: string }
> {
  const cut = await git.createBranch(branch, from);
  switch (cut.kind) {
    case "created":
      return { kind: "cut" };
    case "exists": {
      const kept = await keepEarlierAttempt(branch, git);
      if (kept.kind === "checked-out") return kept;
      const again = await git.createBranch(branch, from);
      if (again.kind !== "created") {
        throw new Error(
          `${branch} was kept as ${kept.keptAs}, but cutting it again from ${from} came to ${again.kind}.`,
        );
      }
      return { kind: "cut", keptAs: kept.keptAs };
    }
    case "missing-base":
      // Each branch is cut from the feature branch, which the drain cut or
      // found as it started.
      throw new Error(`${from} is gone, so ${branch} can't be cut from it.`);
    default:
      throw new Error(
        `A branch creation of an unknown kind: ${JSON.stringify(cut satisfies never)}`,
      );
  }
}
