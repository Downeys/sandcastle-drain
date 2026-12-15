import { execFile } from "node:child_process";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

/**
 * Adds each folder to the target repo's info/exclude, unless it's there
 * (ADR 0003), so the repo's status stays clean. sandcastle keeps its
 * worktrees, logs and patches in `.sandcastle/`, and keeps a worktree whose
 * status isn't clean when it closes. drain keeps its logs and its story
 * runs' state in its runs folder.
 */
export async function excludeFolders(
  root: string,
  folders: readonly string[],
): Promise<void> {
  const { stdout } = await promisify(execFile)(
    "git",
    ["rev-parse", "--git-path", "info/exclude"],
    { cwd: root },
  );
  const file = path.resolve(root, stdout.trim());
  await mkdir(path.dirname(file), { recursive: true });
  const text = await readFile(file, "utf8").catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return "";
    }
    throw error;
  });
  const lines = new Set(text.split("\n").map((line) => line.trim()));
  const missing = folders.filter((folder) => !lines.has(folder));
  if (missing.length === 0) return;
  const newline = text === "" || text.endsWith("\n") ? "" : "\n";
  await appendFile(
    file,
    `${newline}${missing.map((folder) => `${folder}\n`).join("")}`,
  );
}
