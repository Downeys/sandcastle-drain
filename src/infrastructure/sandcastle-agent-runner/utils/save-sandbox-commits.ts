import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import { mustExec } from "./must-exec.ts";

/**
 * Saves the sandbox's commits since it opened, as a `git format-patch`
 * series in `<call>.sandbox-commits.patch` in the story run's logs. Returns
 * a sentence that names the file relative to the target repo, or says there
 * were no commits.
 */
export async function saveSandboxCommits(
  open: OpenSandbox,
  call: string,
): Promise<string> {
  const series = Buffer.from(
    await mustExec(
      open.sandbox,
      saveCommitsCommand(open.openingHead, call),
      "save the commits",
    ),
    "base64",
  );
  if (series.length === 0) return "The sandbox made no commits since it opened";
  await mkdir(open.logs, { recursive: true });
  const saved = path.join(open.logs, `${call}.sandbox-commits.patch`);
  await writeFile(saved, series);
  return `The sandbox's commits since it opened are in ${path.relative(open.root, saved)}`;
}

/**
 * Prints the sandbox's commits since `from`, as a `git format-patch` series,
 * in base64. The series goes to a file in the git dir first, since a pipe
 * would hide format-patch's exit status. The file is the call's own, since
 * lenses' calls end at once.
 */
function saveCommitsCommand(from: string, call: string): string {
  return `drain_git_dir="$(git rev-parse --absolute-git-dir)" || exit 1
drain_series="$drain_git_dir/drain-sandbox-commits-${call}.patch"
if ! git format-patch --stdout ${from}..HEAD > "$drain_series"; then rm -f "$drain_series"; exit 1; fi
base64 < "$drain_series"
drain_status=$?
rm -f "$drain_series"
exit "$drain_status"`;
}
