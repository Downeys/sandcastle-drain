import type { ScratchRepo } from "../../../types/scratch-repo.ts";

/** The folder of the worktree that has the branch checked out. */
export async function worktreeOf(
  repo: ScratchRepo,
  branch: string,
): Promise<string> {
  const worktrees = (await repo.git("worktree", "list", "--porcelain")).split(
    /\r?\n\r?\n/u,
  );
  const lines = worktrees
    .map((worktree) => worktree.split(/\r?\n/u))
    .find((each) => each.includes(`branch refs/heads/${branch}`));
  const folder = lines
    ?.find((line) => line.startsWith("worktree "))
    ?.slice("worktree ".length);
  if (folder === undefined) {
    throw new Error(`No worktree has ${branch} checked out.`);
  }
  return folder;
}
