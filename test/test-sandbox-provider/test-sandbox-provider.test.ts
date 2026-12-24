import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { claudeCode, createSandbox, type Sandbox } from "@ai-hero/sandcastle";
import { expect, onTestFinished, test } from "vitest";
import { installStubClaude } from "../stub-claude/stub-claude.ts";
import type { Script } from "../stub-claude/types/script.ts";
import type { StubClaude } from "../stub-claude/types/stub-claude.ts";
import type { ScratchRepo } from "../types/scratch-repo.ts";
import { createScratchRepo } from "../utils/scratch-repo.ts";
import { shellQuote } from "../utils/shell-quote.ts";
import { tempFolder } from "../utils/temp-folder.ts";
import { createTestSandboxProvider } from "./test-sandbox-provider.ts";
import type { TestSandboxProvider } from "./types/test-sandbox-provider.ts";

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

test(
  "a sandbox command's output streams back line by line while it runs",
  async () => {
    const { provider, sandbox } = await openStorySandbox({ calls: [] });
    const go = path.join(provider.root, "go");

    // The command waits up to 10 seconds for a file that the test writes only
    // once it has seen the first line.
    const lines: string[] = [];
    await sandbox.exec(
      [
        "echo ready",
        "waited=0",
        `while [ ! -f ${shellQuote(forwardSlashes(go))} ] && [ $waited -lt 100 ]; do sleep 0.1; waited=$((waited + 1)); done`,
        `if [ -f ${shellQuote(forwardSlashes(go))} ]; then echo streamed; else echo buffered; fi`,
      ].join("\n"),
      {
        onLine: (line) => {
          lines.push(line);
          if (line === "ready") writeFileSync(go, "");
        },
      },
    );

    expect(lines).toEqual(["ready", "streamed"]);
  },
  SANDBOX_TIMEOUT,
);

test(
  "a sandbox hands each command it runs to onExec, as it was given",
  async () => {
    const commands: string[] = [];
    const { sandbox } = await openStorySandbox(
      { calls: [] },
      { onExec: (command) => commands.push(command) },
    );

    await sandbox.exec("printf 'it''s'");
    await sandbox.exec("printf two\nprintf three");

    expect(commands.slice(-2)).toEqual([
      "printf 'it''s'",
      "printf two\nprintf three",
    ]);
  },
  SANDBOX_TIMEOUT,
);

test(
  "a sandbox command reports its own exit code, output and errors",
  async () => {
    const { sandbox } = await openStorySandbox({ calls: [] });

    const result = await sandbox.exec("printf out; printf err >&2; exit 3");

    expect(result).toEqual({ stdout: "out", stderr: "err", exitCode: 3 });
  },
  SANDBOX_TIMEOUT,
);

test(
  "a sandbox command and its output keep quotes, backslashes and non-ASCII text",
  async () => {
    const { sandbox } = await openStorySandbox({ calls: [] });

    const lines: string[] = [];
    await sandbox.exec(
      String.raw`printf '%s\r\n' "a \"quoted\" word" 'back\\slash' "it's"; printf 'naïve – ✓'`,
      { onLine: (line) => lines.push(line) },
    );

    expect(lines).toEqual([
      'a "quoted" word',
      String.raw`back\\slash`,
      "it's",
      "naïve – ✓",
    ]);
  },
  SANDBOX_TIMEOUT,
);

test(
  "each story's sandbox has a folder and a Claude folder of its own, gone once it closes",
  async () => {
    const repo = await createScratchRepo();
    const stub = await installStubClaude({ calls: [] });
    const provider = await createTestSandboxProvider({
      root: await tempFolder("drain-root-"),
      stubBinDir: stub.binDir,
    });
    const open = (story: string) =>
      createSandbox({
        branch: `story/walking-skeleton/${story}`,
        baseBranch: "main",
        cwd: repo.path,
        sandbox: provider.forStory(story),
      });
    const first = await open("first");
    const second = await open("second");
    onTestFinished(async () => {
      await Promise.all([first.close(), second.close()]);
    });

    const claudeFolders = await Promise.all(
      [first, second].map(
        async (sandbox) =>
          (await sandbox.exec('printf %s "$CLAUDE_CONFIG_DIR"')).stdout,
      ),
    );
    await first.close();

    const stories = path.join(provider.root, "s");
    expect({
      claudeFolders: claudeFolders.map((folder) =>
        path.relative(stories, folder),
      ),
      firstFolderRemains: existsSync(path.join(stories, "first")),
      secondFolderRemains: existsSync(path.join(stories, "second")),
    }).toEqual({
      claudeFolders: [
        path.join("first", "claude"),
        path.join("second", "claude"),
      ],
      firstFolderRemains: false,
      secondFolderRemains: true,
    });
  },
  SANDBOX_TIMEOUT,
);

test(
  "a temp folder that a sandbox command makes is still there for its next command, while another drain's sandbox runs",
  async () => {
    // sandcastle's patch-out sync makes a folder with mktemp in one command
    // and lists it in the next, while other drains' sandboxes run.
    const { sandbox } = await openStorySandbox({ calls: [] });
    const { sandbox: other } = await openStorySandbox({ calls: [] });
    const made = await sandbox.exec(
      'folder=$(mktemp -d -t drain-test-XXXXXX) && touch "$folder/kept" && printf %s "$folder"',
    );

    const otherStarted = Promise.withResolvers<void>();
    const otherRun = other.exec("echo started; sleep 3", {
      onLine: (line) => {
        if (line === "started") otherStarted.resolve();
      },
    });
    await otherStarted.promise;
    const listed = await sandbox.exec(`ls ${shellQuote(made.stdout)}`);
    await otherRun;

    expect(listed).toEqual({ stdout: "kept\n", stderr: "", exitCode: 0 });
  },
  SANDBOX_TIMEOUT,
);

test(
  "commands that set the global git config run one at a time, across every story's sandbox, as stage 3's provider runs them",
  async () => {
    // Parallel agent calls each have sandcastle set the global git config,
    // which git refuses while another command holds its lock.
    const repo = await createScratchRepo();
    const stub = await installStubClaude({ calls: [] });
    const provider = await createTestSandboxProvider({
      root: await tempFolder("drain-root-"),
      stubBinDir: stub.binDir,
    });
    const open = (story: string) =>
      createSandbox({
        branch: `story/walking-skeleton/${story}`,
        baseBranch: "main",
        cwd: repo.path,
        sandbox: provider.forStory(story),
      });
    const sandboxes = [await open("first"), await open("second")];
    onTestFinished(async () => {
      await Promise.all(sandboxes.map((sandbox) => sandbox.close()));
    });
    // Distinct commands, each failing if another holds the lock folder while it runs.
    const lock = shellQuote(forwardSlashes(path.join(provider.root, "lock")));
    const command = (index: number) =>
      `git config --global --add safe.directory x${index}; mkdir ${lock} || exit 9; sleep 0.2; rmdir ${lock}`;

    const runs = await Promise.all(
      [...sandboxes, ...sandboxes].map((sandbox, index) =>
        sandbox.exec(command(index)),
      ),
    );

    expect(runs.map(({ exitCode }) => exitCode)).toEqual([0, 0, 0, 0]);
  },
  SANDBOX_TIMEOUT,
);

test(
  "a command that sets the global git config as an earlier one did runs once, and the others wait for it",
  async () => {
    // On Windows, git fails to read the global git config while another
    // command replaces it, and sandcastle sets it again before every agent call.
    const { provider, sandbox } = await openStorySandbox({ calls: [] });
    const counter = path.join(provider.root, "counter");
    const command = `git config --global user.name x; echo ran >> ${shellQuote(forwardSlashes(counter))}`;

    const parallel = await Promise.all(
      [1, 2, 3, 4].map(() => sandbox.exec(command)),
    );
    const after = await sandbox.exec(command);

    expect({
      exitCodes: [...parallel, after].map(({ exitCode }) => exitCode),
      runs: (await readFile(counter, "utf8")).split("\n").filter(Boolean),
      name: (await sandbox.exec("git config --global user.name")).stdout,
    }).toEqual({
      exitCodes: [0, 0, 0, 0, 0],
      runs: ["ran"],
      name: "x\n",
    });
  },
  SANDBOX_TIMEOUT,
);

test(
  "a command that set the global git config and failed runs again",
  async () => {
    const { provider, sandbox } = await openStorySandbox({ calls: [] });
    const counter = path.join(provider.root, "counter");
    const command = `git config --global user.name x; echo ran >> ${shellQuote(forwardSlashes(counter))}; exit 3`;

    const first = await sandbox.exec(command);
    const second = await sandbox.exec(command);

    expect({
      exitCodes: [first.exitCode, second.exitCode],
      runs: (await readFile(counter, "utf8")).split("\n").filter(Boolean),
    }).toEqual({ exitCodes: [3, 3], runs: ["ran", "ran"] });
  },
  SANDBOX_TIMEOUT,
);

test(
  "every agent call in a sandbox sends the same three global git config commands",
  async () => {
    // The provider runs each of them once, so a sandcastle upgrade that sends
    // different ones on each agent call would rewrite the file mid-read again.
    const commands: string[] = [];
    const { provider, sandbox } = await openStorySandbox(
      {
        calls: [
          { promptContains: "Implement the story" },
          { promptContains: "Review the story" },
        ],
      },
      { onExec: (command) => commands.push(command) },
    );
    const run = (prompt: string) =>
      sandbox.run({
        agent: claudeCode("claude-stub-5"),
        prompt,
        logging: logFile(provider),
      });

    await run("Implement the story.");
    await run("Review the story.");

    const configCommands = commands.filter((command) =>
      command.startsWith("git config --global "),
    );
    const repoDir = forwardSlashes(storyRepo(provider));
    const perCall = [
      `git config --global --add safe.directory "${repoDir}"`,
      'git config --global user.name "Scratch Repo"',
      'git config --global user.email "scratch@example.invalid"',
    ];
    expect(configCommands).toEqual([...perCall, ...perCall]);
  },
  SANDBOX_TIMEOUT,
);

test(
  "a sandbox swaps its fresh clone into place while another process briefly holds it",
  async () => {
    // On Windows, a virus scan or the indexer may hold sandcastle's fresh
    // clone for a moment, and a folder that's held can't be renamed.
    const { provider, sandbox } = await openStorySandbox({ calls: [] });
    const worktree = storyRepo(provider);
    const clone = `${worktree}_clone`;
    await mkdir(clone);
    await writeFile(path.join(clone, "file.txt"), "cloned\n");
    // A process whose working folder is the clone holds it, past the moment
    // the swap removes the old worktree and first tries the rename.
    const holder = spawn(process.execPath, ["-e", HOLD_UNTIL_GONE, worktree], {
      cwd: clone,
      stdio: "ignore",
    });
    const held = once(holder, "exit");
    onTestFinished(async () => {
      holder.kill();
      await held;
    });
    await once(holder, "spawn");

    const swap = await sandbox.exec(cloneSwap(provider));

    expect({
      swap,
      file: existsSync(path.join(worktree, "file.txt")),
      cloneRemains: existsSync(clone),
    }).toEqual({
      swap: { stdout: "", stderr: "", exitCode: 0 },
      file: true,
      cloneRemains: false,
    });
  },
  SANDBOX_TIMEOUT,
);

test(
  "opening a sandbox sends the command that swaps its fresh clone into place",
  async () => {
    // The provider does that swap itself, so a sandcastle upgrade that words
    // it otherwise would bring back the flake it fixes.
    const commands: string[] = [];
    const { provider } = await openStorySandbox(
      { calls: [] },
      { onExec: (command) => commands.push(command) },
    );

    const swap = cloneSwap(provider);
    expect(commands.filter((command) => command === swap)).toEqual([swap]);
  },
  SANDBOX_TIMEOUT,
);

test(
  "every flag claudeCode() builds reaches the stub through the sandbox as it was given",
  async () => {
    const resumed = "2c4e6a8b-0d1f-4a3b-8c5d-7e9f1a3b5c7d";
    // Slashes, colons, stars and spaces, which MSYS on Windows could rewrite.
    const settings = {
      permissions: { deny: ["Read(/home/agent/.ssh/**)", "Bash(git push:*)"] },
    };
    const { stub, provider, sandbox } = await openStorySandbox({
      calls: [{ promptContains: "Fix your result" }],
    });

    await sandbox.run({
      agent: claudeCode("claude-stub-5", {
        effort: "high",
        maxTurns: 40,
        maxBudgetUsd: 2.5,
        config: settings,
        extraArgs: ["--resume", resumed],
      }),
      prompt: "Fix your result.",
      logging: logFile(provider),
    });

    const invocations = await stub.invocations();
    expect(invocations.map(({ args }) => args)).toEqual([
      [
        "--print",
        "--verbose",
        "--dangerously-skip-permissions",
        "--output-format",
        "stream-json",
        "--model",
        "claude-stub-5",
        "--effort",
        "high",
        "--max-turns",
        "40",
        "--max-budget-usd",
        "2.5",
        "--settings",
        JSON.stringify(settings),
        "--resume",
        resumed,
      ],
    ]);
  },
  SANDBOX_TIMEOUT,
);

const forwardSlashes = (hostPath: string): string =>
  hostPath.split(path.sep).join("/");

/** A Node script that runs until the folder it's given is gone, and a second more. */
const HOLD_UNTIL_GONE = `
const poll = setInterval(() => {
  if (require("node:fs").existsSync(process.argv[1])) return;
  clearInterval(poll);
  setTimeout(() => {}, 1000);
}, 10);
`;

const logFile = (provider: TestSandboxProvider) =>
  ({
    type: "file",
    path: path.join(provider.root, "sandcastle.log"),
  }) as const;

const storyRepo = (provider: TestSandboxProvider): string =>
  path.join(provider.root, "s", "stub-claude", "repo");

/** The command sandcastle 0.20 sends to swap a story's fresh clone into place. */
const cloneSwap = (provider: TestSandboxProvider): string => {
  const worktree = forwardSlashes(storyRepo(provider));
  return `rm -rf "${worktree}" && mv "${worktree}_clone" "${worktree}"`;
};

const isInside = (folder: string, target: string | undefined): boolean => {
  if (target === undefined) return false;
  const relative = path.relative(folder, target);
  return (
    relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
  );
};

/** Opens a sandbox on a new story branch of a scratch repo, with the stub as its `claude`. */
async function openStorySandbox(
  script: Script,
  { onExec }: { readonly onExec?: (command: string) => void } = {},
): Promise<{
  repo: ScratchRepo;
  stub: StubClaude;
  provider: TestSandboxProvider;
  sandbox: Sandbox;
}> {
  const repo = await createScratchRepo();
  const stub = await installStubClaude(script);
  const provider = await createTestSandboxProvider({
    root: await tempFolder("drain-root-"),
    stubBinDir: stub.binDir,
    ...(onExec === undefined ? {} : { onExec }),
  });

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
