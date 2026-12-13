import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { shellQuote } from "../support/shell-quote.ts";
import { tempFolder } from "../support/temp-folder.ts";
import type { Script } from "./script.ts";

/** A stub `claude`, installed in a temp folder, that replays a script. */
export type StubClaude = {
  /** The folder holding the stub's `claude`. A sandbox puts it first on its PATH. */
  readonly binDir: string;
};

/** The stub's own command line, run by Node without a build. */
export const STUB_CLAUDE_CLI = path.join(import.meta.dirname, "cli.ts");

/**
 * Installs a stub `claude` that replays the script. Its `claude` is a POSIX
 * shell script, so sandcastle's commands run it on every system: Git for
 * Windows' sh runs a file that starts with `#!`.
 */
export async function installStubClaude(script: Script): Promise<StubClaude> {
  const dir = await tempFolder("drain-stub-");
  const binDir = path.join(dir, "bin");
  await mkdir(binDir);
  await writeFile(path.join(dir, "script.json"), JSON.stringify(script));

  // The stub's folder goes in as an argument, so the environment the stub
  // records is the sandbox's own. The warning flag keeps Node's notice about
  // type stripping out of stderr, which sandcastle shows on a failure.
  const command = [
    forwardSlashes(process.execPath),
    "--disable-warning=ExperimentalWarning",
    forwardSlashes(STUB_CLAUDE_CLI),
    forwardSlashes(dir),
  ]
    .map(shellQuote)
    .join(" ");
  await writeFile(
    path.join(binDir, "claude"),
    `#!/bin/sh\nexec ${command} "$@"\n`,
    {
      mode: 0o755,
    },
  );

  return { binDir };
}

const forwardSlashes = (hostPath: string): string =>
  hostPath.split(path.sep).join("/");
