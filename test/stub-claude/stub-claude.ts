import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { tempFolder } from "../support/temp-folder.ts";
import type { Script } from "./script.ts";

/** A stub `claude`, installed in a temp folder, that replays a script. */
export type StubClaude = {
  /** The folder holding the stub's `claude`. A sandbox puts it first on its PATH. */
  readonly binDir: string;
};

/** Installs a stub `claude` that replays the script. */
export async function installStubClaude(script: Script): Promise<StubClaude> {
  const dir = await tempFolder("drain-stub-");
  const binDir = path.join(dir, "bin");
  await mkdir(binDir);
  await writeFile(path.join(dir, "script.json"), JSON.stringify(script));
  return { binDir };
}
