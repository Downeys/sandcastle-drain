import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import { mustExec } from "./must-exec.ts";

/** How many characters of a tree's id a reason gives. */
const SHORT_ID = 7;

/**
 * The tree check (ADR 0003): how the story branch on the host differs from
 * `HEAD` in the sandbox, if their trees differ or the branch is gone.
 */
export async function treeCheck(
  open: OpenSandbox,
): Promise<string | undefined> {
  const host = await hostTree(open.root, open.branch);
  if (host === undefined) return "the sandbox's branch is gone from the host";
  const sandbox = await mustExec(
    open.sandbox,
    "git rev-parse --verify 'HEAD^{tree}'",
    "read the tree at HEAD",
  );
  const sandboxTree = sandbox.trim();
  if (host === sandboxTree) return undefined;
  return `the sandbox's branch has tree ${host.slice(0, SHORT_ID)} on the host and ${sandboxTree.slice(0, SHORT_ID)} in the sandbox`;
}

/** The tree of a branch on the host, or undefined if there's no such branch. */
async function hostTree(
  root: string,
  branch: string,
): Promise<string | undefined> {
  try {
    const { stdout } = await promisify(execFile)(
      "git",
      ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{tree}`],
      { cwd: root },
    );
    return stdout.trim();
  } catch (error) {
    // --verify --quiet exits 1, and says nothing, for a ref that's missing.
    if (error instanceof Error && "code" in error && error.code === 1) {
      return undefined;
    }
    throw error;
  }
}
