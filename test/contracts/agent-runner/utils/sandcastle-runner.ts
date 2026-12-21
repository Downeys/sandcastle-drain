import { writeFile } from "node:fs/promises";
import path from "node:path";
import { SandcastleAgentRunner } from "../../../../src/infrastructure/sandcastle-agent-runner/sandcastle-agent-runner.ts";
import { installStubClaude } from "../../../stub-claude/stub-claude.ts";
import type { ScriptedCall } from "../../../stub-claude/types/scripted-call.ts";
import type { StubClaude } from "../../../stub-claude/types/stub-claude.ts";
import { createTestSandboxProvider } from "../../../test-sandbox-provider/test-sandbox-provider.ts";
import type { TestSandboxProvider } from "../../../test-sandbox-provider/types/test-sandbox-provider.ts";
import type { ScratchRepo } from "../../../types/scratch-repo.ts";
import { createScratchRepo } from "../../../utils/scratch-repo.ts";
import { tempFolder } from "../../../utils/temp-folder.ts";
import { STORY_BRANCH } from "../constants/story-branch.ts";
import { tickingClock } from "./ticking-clock.ts";

/**
 * A SandcastleAgentRunner on a scratch repo that has the ledger story's
 * branch, whose sandboxes run on the host with a stub `claude`.
 */
export async function sandcastleRunner(
  calls: readonly ScriptedCall[],
  {
    onExec,
    committed = {},
  }: {
    readonly onExec?: (command: string) => void;
    /** Files committed on main before the story branch is cut from it. */
    readonly committed?: Readonly<Record<string, string>>;
  } = {},
): Promise<{
  runner: SandcastleAgentRunner;
  repo: ScratchRepo;
  stub: StubClaude;
  sandboxProvider: TestSandboxProvider;
  /** The drain's logs folder, in the repo as a real drain's is. */
  logs: string;
}> {
  const repo = await createScratchRepo();
  const files = Object.entries(committed);
  for (const [file, content] of files) {
    await writeFile(path.join(repo.path, file), content);
  }
  if (files.length > 0) {
    await repo.git("add", "--", ...files.map(([file]) => file));
    await repo.git("commit", "--quiet", "--message", "chore: arrange main");
  }
  await repo.git("branch", STORY_BRANCH, "main");
  const stub = await installStubClaude({ calls });
  const sandboxProvider = await createTestSandboxProvider({
    root: await tempFolder("drain-root-"),
    stubBinDir: stub.binDir,
    ...(onExec === undefined ? {} : { onExec }),
  });
  const logs = path.join(repo.path, ".sandcastle-drain", "runs", "test-drain");
  return {
    runner: new SandcastleAgentRunner({
      root: repo.path,
      sandboxProvider,
      logs,
      now: tickingClock(),
    }),
    repo,
    stub,
    sandboxProvider,
    logs,
  };
}
