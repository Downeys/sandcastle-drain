import { createSandbox } from "@ai-hero/sandcastle";
import { expect, onTestFinished, test } from "vitest";
import { installStubClaude } from "../stub-claude/stub-claude.ts";
import { createScratchRepo } from "../support/scratch-repo.ts";
import { createTestSandboxProvider } from "./test-sandbox-provider.ts";

const STORY_BRANCH = "story/walking-skeleton/stub-claude";

// Windows runs every sandbox command through Git for Windows' sh, which is slow to start.
const SANDBOX_TIMEOUT = 60_000;

test(
  "a sandbox opened on a story branch starts at that branch's commit",
  async () => {
    const repo = await createScratchRepo();
    const stub = await installStubClaude({ calls: [] });
    const provider = await createTestSandboxProvider({ stub });

    const sandbox = await createSandbox({
      branch: STORY_BRANCH,
      baseBranch: "main",
      cwd: repo.path,
      sandbox: provider.forStory("stub-claude"),
    });
    onTestFinished(async () => {
      await sandbox.close();
    });

    const head = await sandbox.exec("git rev-parse HEAD");
    expect(head.stdout.trim()).toBe(await repo.git("rev-parse", "main"));
  },
  SANDBOX_TIMEOUT,
);
