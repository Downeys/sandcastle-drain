import type { FakeGit } from "../contracts/git/fakes/fake-git.ts";

/**
 * Lands a story's work on the accounting feature branch as an earlier drain
 * did, cutting the branch from main if it's missing.
 */
export async function landEarlier(
  git: FakeGit,
  id: string,
  summary: string,
): Promise<void> {
  const storyBranch = `story/accounting/${id}`;
  await git.createBranch("feature/accounting", "main");
  await git.createBranch(storyBranch, "feature/accounting");
  git.commit(storyBranch, { [`${id}.txt`]: "1\n" });
  await git.squashBranch(storyBranch, "feature/accounting", {
    kind: "story",
    story: id,
    subject: `feat(${id}): drain ${id}`,
    summary,
  });
}
