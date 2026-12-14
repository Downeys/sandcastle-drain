import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Git } from "../../application/contracts/git/git.ts";
import type { BranchCreation } from "../../application/contracts/git/types/branch-creation.ts";

const run = promisify(execFile);

/**
 * The target repo's git on the host. It runs the `git` command without a
 * shell, and reads only exit codes and stdout: git's messages on stderr
 * depend on the host's language.
 */
export class HostGit implements Git {
  readonly #root: string;

  constructor({ root }: { readonly root: string }) {
    this.#root = root;
  }

  readonly createBranch = async (
    branch: string,
    from: string,
  ): Promise<BranchCreation> => {
    if (await this.#hasBranch(branch)) return { kind: "exists" };
    if (!(await this.#hasBranch(from))) return { kind: "missing-base" };
    // A full ref, so git never takes a tag or origin's branch for `from`.
    await this.#git("branch", "--no-track", branch, `refs/heads/${from}`);
    return { kind: "created" };
  };

  async #hasBranch(branch: string): Promise<boolean> {
    try {
      await this.#git(
        "show-ref",
        "--verify",
        "--quiet",
        `refs/heads/${branch}`,
      );
      return true;
    } catch (error) {
      // show-ref exits 1 when the ref isn't there, and 128 when git fails.
      if (exitCode(error) === 1) return false;
      throw error;
    }
  }

  async #git(...args: string[]): Promise<string> {
    const { stdout } = await run("git", args, { cwd: this.#root });
    return stdout;
  }
}

function exitCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}
