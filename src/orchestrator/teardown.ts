/**
 * Windows teardown handling for sandcastle worktrees.
 *
 * On Windows, sandcastle's internal `WorktreeManager.remove()` throws after a
 * successful agent run because pnpm's `node_modules/.pnpm/` symlink farm
 * defeats git's recursive teardown ("Function not implemented"). That throw is
 * the expected exit path for any Windows drain that runs `pnpm install`, not
 * an error — the agent's commits are already on the branch. We read them back
 * here and let the wrapper label the run as `ok (windows-teardown)`.
 *
 * Recovery is narrowed to that exact error: `isWindowsTeardownError` checks
 * both platform and message, so a sandcastle 0.13.0+ `is_error: true` throw
 * (or any other failure that happens to leave partial commits behind) does
 * NOT get laundered into an ok run.
 *
 * See src/content/agent-docs/sandcastle-windows-cleanup.md for background.
 */
import { execa } from 'execa';

const WINDOWS_TEARDOWN_MARKER = 'Function not implemented';

export function isWindowsTeardownError(
  err: unknown,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform !== 'win32') return false;
  if (!(err instanceof Error)) return false;
  return err.message.includes(WINDOWS_TEARDOWN_MARKER);
}

async function branchExists(branch: string, cwd: string): Promise<boolean> {
  const result = await execa('git', ['rev-parse', '--verify', branch], { cwd, reject: false });
  return result.exitCode === 0;
}

export async function recoverCommitsFromBranch(
  branch: string,
  cwd: string,
): Promise<{ sha: string }[]> {
  if (!(await branchExists(branch, cwd))) return [];
  const result = await execa('git', ['log', 'main..' + branch, '--format=%H'], {
    cwd,
    reject: false,
  });
  if (result.exitCode !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((sha) => ({ sha }));
}

export async function tryRecoverCommits(args: {
  result: unknown;
  runError: unknown;
  branch: string;
  cwd: string;
  platform?: NodeJS.Platform;
}): Promise<{ sha: string }[]> {
  if (args.result !== undefined) return [];
  if (!isWindowsTeardownError(args.runError, args.platform)) return [];
  const recovered = await recoverCommitsFromBranch(args.branch, args.cwd);
  if (recovered.length > 0) {
    console.log(
      `[wrapper] read ${recovered.length} commit(s) from ${args.branch} after sandcastle.run() threw on Windows teardown`,
    );
  }
  return recovered;
}
