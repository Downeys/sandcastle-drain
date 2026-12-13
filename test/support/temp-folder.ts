import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";

/**
 * Makes a new temp folder that is removed when the running test finishes.
 *
 * It returns the folder's real path. The realpath from node:fs/promises is the
 * native one: it expands Windows' short names, such as RUNNER~1 on GitHub's
 * runners, and macOS's /var link. sandcastle deletes a worktree whose path
 * doesn't match the one git reports for it.
 */
export async function tempFolder(prefix: string): Promise<string> {
  const folder = await realpath(await mkdtemp(path.join(tmpdir(), prefix)));
  onTestFinished(() =>
    rm(folder, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    }),
  );
  return folder;
}
