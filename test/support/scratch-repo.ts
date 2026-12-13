import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { tempFolder } from "./temp-folder.ts";

export type ScratchRepo = {
  readonly path: string;
  /** Runs git in the repo and returns its trimmed output. Throws if git fails. */
  git(...args: string[]): Promise<string>;
};

/**
 * Makes a target repo in a temp folder: `main` with one commit, and a local
 * identity, which sandcastle copies into the sandbox. CI runners have no
 * global identity.
 */
export async function createScratchRepo(): Promise<ScratchRepo> {
  const repo = await tempFolder("drain-repo-");
  const git = async (...args: string[]): Promise<string> => {
    const { stdout } = await promisify(execFile)("git", args, { cwd: repo });
    return stdout.trim();
  };

  await git("init", "--quiet", "--initial-branch=main");
  await git("config", "user.name", "Scratch Repo");
  await git("config", "user.email", "scratch@example.invalid");
  await writeFile(path.join(repo, "README.md"), "# Scratch repo\n");
  await git("add", "README.md");
  await git("commit", "--quiet", "--message", "chore: start the scratch repo");

  return { path: repo, git };
}
