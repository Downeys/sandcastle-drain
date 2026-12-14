import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { shellQuote } from "../utils/shell-quote.ts";
import { tempFolder } from "../utils/temp-folder.ts";
import { STUB_CLAUDE_CLI } from "./constants/stub-claude-cli.ts";
import type { Invocation } from "./types/invocation.ts";
import type { Script } from "./types/script.ts";
import type { StubClaude } from "./types/stub-claude.ts";
import { isInvocationFile } from "./utils/is-invocation-file.ts";
import { parseInvocation } from "./utils/parse-invocation.ts";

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
    { mode: 0o755 },
  );

  return { dir, binDir, invocations: () => readInvocations(dir) };
}

async function readInvocations(dir: string): Promise<Invocation[]> {
  const log = path.join(dir, "invocations");
  const files = (await readdir(log).catch(() => []))
    .filter(isInvocationFile)
    .toSorted();
  return Promise.all(
    files.map(async (file) =>
      parseInvocation(await readFile(path.join(log, file), "utf8")),
    ),
  );
}

const forwardSlashes = (hostPath: string): string =>
  hostPath.split(path.sep).join("/");
