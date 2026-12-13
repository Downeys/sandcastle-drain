import path from "node:path";
import { claudeCode, createSandbox, type Sandbox } from "@ai-hero/sandcastle";
import { expect, onTestFinished, test } from "vitest";
import type { Script } from "../stub-claude/script.ts";
import {
  installStubClaude,
  type StubClaude,
} from "../stub-claude/stub-claude.ts";
import {
  createScratchRepo,
  type ScratchRepo,
} from "../support/scratch-repo.ts";
import {
  createTestSandboxProvider,
  type TestSandboxProvider,
} from "./test-sandbox-provider.ts";

const STORY_BRANCH = "story/walking-skeleton/stub-claude";

// Windows runs every sandbox command through Git for Windows' sh, which is slow to start.
const SANDBOX_TIMEOUT = 60_000;

test(
  "a sandbox opened on a story branch starts at that branch's commit",
  async () => {
    const { repo, sandbox } = await openStorySandbox({ calls: [] });

    const head = await sandbox.exec("git rev-parse HEAD");

    expect(head.stdout.trim()).toBe(await repo.git("rev-parse", "main"));
  },
  SANDBOX_TIMEOUT,
);

test(
  "a scripted agent call's commit reaches the story branch on the host",
  async () => {
    const sessionId = "0b6f1c3e-5d2a-4e8b-9f47-2c1d8a6e3b90";
    const { repo, provider, sandbox } = await openStorySandbox({
      calls: [
        {
          promptContains: "Implement the story",
          sessionId,
          commits: [
            {
              message: "feat: greet the reader",
              files: { "src/greeting.txt": "Hello, reader.\n" },
            },
          ],
          result: { result: "Done." },
        },
      ],
    });

    const run = await sandbox.run({
      agent: claudeCode("claude-stub-5"),
      prompt: "Implement the story.",
      logging: {
        type: "file",
        path: path.join(provider.root, "sandcastle.log"),
      },
    });

    expect(await repo.git("log", "-1", "--format=%s", STORY_BRANCH)).toBe(
      "feat: greet the reader",
    );
    expect(await repo.git("show", `${STORY_BRANCH}:src/greeting.txt`)).toBe(
      "Hello, reader.",
    );
    expect(run.iterations.map((iteration) => iteration.sessionId)).toEqual([
      sessionId,
    ]);
  },
  SANDBOX_TIMEOUT,
);

/** Opens a sandbox on a new story branch of a scratch repo, with the stub as its `claude`. */
async function openStorySandbox(script: Script): Promise<{
  repo: ScratchRepo;
  stub: StubClaude;
  provider: TestSandboxProvider;
  sandbox: Sandbox;
}> {
  const repo = await createScratchRepo();
  const stub = await installStubClaude(script);
  const provider = await createTestSandboxProvider({ stub });

  const sandbox = await createSandbox({
    branch: STORY_BRANCH,
    baseBranch: "main",
    cwd: repo.path,
    sandbox: provider.forStory("stub-claude"),
  });
  // Registered after the temp folders, so it runs before they are removed.
  onTestFinished(async () => {
    await sandbox.close();
  });

  return { repo, stub, provider, sandbox };
}
