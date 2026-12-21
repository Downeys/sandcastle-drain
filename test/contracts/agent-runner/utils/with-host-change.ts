import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { AgentRunner } from "../../../../src/application/contracts/agent-runner/agent-runner.ts";
import type { ScratchRepo } from "../../../types/scratch-repo.ts";
import { worktreeOf } from "./worktree-of.ts";

/**
 * A runner whose sandboxes open with a change in sandcastle's host worktree
 * of the story branch: an untracked `ledger-1.txt` unlike the implementer's,
 * so that `git am` can't apply the implementer's first commit, or that file
 * committed, which the sandbox never sees.
 */
export function withHostChange(
  runner: AgentRunner,
  repo: ScratchRepo,
  change: "untracked" | "committed",
): AgentRunner {
  return {
    openSandbox: async (story) => {
      const opening = await runner.openSandbox(story);
      if (opening.kind !== "opened") return opening;
      const worktree = await worktreeOf(repo, story.branch);
      await writeFile(path.join(worktree, "ledger-1.txt"), "The host's own.\n");
      if (change === "committed") {
        await repo.git("-C", worktree, "add", "ledger-1.txt");
        await repo.git(
          "-C",
          worktree,
          "commit",
          "--quiet",
          "--message",
          "chore: change the story branch on the host",
        );
      }
      return opening;
    },
  };
}
