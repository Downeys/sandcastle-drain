import type { Git } from "../../contracts/git/git.ts";

/**
 * Renames a branch left by an earlier drain to its first free attempt name,
 * `<branch>-attempt-<n>` counting from 1, unless a worktree has it checked
 * out (ADR 0006).
 */
export async function keepEarlierAttempt(
  branch: string,
  git: Git,
): Promise<
  | { readonly kind: "kept"; readonly keptAs: string }
  | { readonly kind: "checked-out"; readonly worktree: string }
> {
  for (let attempt = 1; ; attempt += 1) {
    const keptAs = `${branch}-attempt-${attempt}`;
    const rename = await git.renameBranch(branch, keptAs);
    switch (rename.kind) {
      case "renamed":
        return { kind: "kept", keptAs };
      case "exists":
        continue;
      case "checked-out":
        return rename;
      default:
        throw new Error(
          `A branch rename of an unknown kind: ${JSON.stringify(rename satisfies never)}`,
        );
    }
  }
}
