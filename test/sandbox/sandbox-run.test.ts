import { readFile } from "node:fs/promises";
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
      logging: logFile(provider),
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

test(
  "the stub records each agent call's arguments, prompt and working folder",
  async () => {
    const { stub, provider, sandbox } = await openStorySandbox({
      calls: [{ promptContains: "Implement the story" }],
    });

    await sandbox.run({
      agent: claudeCode("claude-stub-5"),
      prompt: "Implement the story.",
      logging: logFile(provider),
    });

    const invocations = await stub.invocations();
    expect(invocations.map(({ args, prompt }) => ({ args, prompt }))).toEqual([
      {
        args: [
          "--print",
          "--verbose",
          "--dangerously-skip-permissions",
          "--output-format",
          "stream-json",
          "--model",
          "claude-stub-5",
        ],
        prompt: "Implement the story.",
      },
    ]);
    expect(path.relative(storyRepo(provider), invocations[0]?.cwd ?? "")).toBe(
      "",
    );
  },
  SANDBOX_TIMEOUT,
);

test(
  "an agent call's home, git config and Claude folder are inside the drain's temp root",
  async () => {
    const { stub, provider, sandbox } = await openStorySandbox({
      calls: [{ promptContains: "Implement the story" }],
    });

    await sandbox.run({
      agent: claudeCode("claude-stub-5"),
      prompt: "Implement the story.",
      logging: logFile(provider),
    });

    const [invocation] = await stub.invocations();
    const env: Readonly<Record<string, string>> = invocation?.env ?? {};
    expect({
      HOME: isInside(provider.root, env["HOME"]),
      GIT_CONFIG_GLOBAL: isInside(provider.root, env["GIT_CONFIG_GLOBAL"]),
      GIT_CONFIG_NOSYSTEM: env["GIT_CONFIG_NOSYSTEM"],
      CLAUDE_CONFIG_DIR: isInside(provider.root, env["CLAUDE_CONFIG_DIR"]),
    }).toEqual({
      HOME: true,
      GIT_CONFIG_GLOBAL: true,
      GIT_CONFIG_NOSYSTEM: "1",
      CLAUDE_CONFIG_DIR: true,
    });
    // sandcastle copies the target repo's identity into the sandbox's global config.
    expect(
      await readFile(path.join(provider.root, "home", ".gitconfig"), "utf8"),
    ).toContain("scratch@example.invalid");
  },
  SANDBOX_TIMEOUT,
);

const logFile = (provider: TestSandboxProvider) =>
  ({
    type: "file",
    path: path.join(provider.root, "sandcastle.log"),
  }) as const;

const storyRepo = (provider: TestSandboxProvider): string =>
  path.join(provider.root, "s", "stub-claude", "repo");

const isInside = (folder: string, target: string | undefined): boolean => {
  if (target === undefined) return false;
  const relative = path.relative(folder, target);
  return (
    relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
  );
};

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
