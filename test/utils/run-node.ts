import { spawn } from "node:child_process";
import type { ProcessRun } from "../types/process-run.ts";

/**
 * Runs a TypeScript script with Node, from source and without a shell, in
 * `cwd`. Node's notice about type stripping stays out of stderr.
 */
export async function runNode(
  cwd: string,
  script: string,
  args: readonly string[],
): Promise<ProcessRun> {
  const child = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", script, ...args],
    { cwd, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  return { exitCode, stdout, stderr };
}
