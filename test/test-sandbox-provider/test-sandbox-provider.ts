// The sandbox provider that drain's tests use in place of drain's Docker
// provider (ADR 0003). It runs sandcastle's sandbox commands with sh in a temp
// folder on the host, so sandcastle's real sync runs on Windows, macOS and
// Linux (docs/features/walking-skeleton/01-stub-claude.md).
import { execFile, spawn } from "node:child_process";
import { access, copyFile, cp, mkdir, rename, rm } from "node:fs/promises";
import { constants, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import {
  createIsolatedSandboxProvider,
  type ExecResult,
  type IsolatedSandboxHandle,
} from "@ai-hero/sandcastle";
import { shellQuote } from "../utils/shell-quote.ts";
import type { TestSandboxProvider } from "./types/test-sandbox-provider.ts";

/**
 * Sets up a drain's temp root in `root`, whose sandboxes run commands with sh
 * on the host. The stub `claude` in `stubBinDir` comes first on every
 * sandbox's PATH, so it is the only `claude` a test reaches. It imports
 * nothing from vitest, so a process that a test starts can use it too.
 */
export async function createTestSandboxProvider(options: {
  readonly root: string;
  readonly stubBinDir: string;
  /** Gets each command a sandbox runs, before it runs, as sandcastle gave it. */
  readonly onExec?: (command: string) => void;
}): Promise<TestSandboxProvider> {
  const { root, stubBinDir, onExec } = options;
  const shell = await hostShell();
  await mkdir(path.join(root, "home"), { recursive: true });
  // Every story's sandbox shares one HOME, and so one global git config.
  const setGlobalGitConfig = globalGitConfigWriter();

  return {
    root,
    forStory: (story) =>
      createIsolatedSandboxProvider({
        name: "drain-test",
        // The variables sandcastle hands in come from the target repo's
        // .sandcastle/.env, filled from the host's environment. drain's
        // provider ignores them (ADR 0003), and so does this one.
        create: () =>
          openStory({
            shell,
            root,
            story,
            stubBinDir,
            setGlobalGitConfig,
            ...(onExec === undefined ? {} : { onExec }),
          }),
      }),
  };
}

/**
 * How sandcastle 0.19 starts each command that sets the global git config,
 * which it runs before every agent call. Git refuses to set it while another
 * command holds its lock, so agent calls that run in parallel collide.
 * Stage 3's provider runs these one at a time with `flock` (ADR 0003). Git
 * for Windows has no `flock`, so this provider queues them instead. It also
 * runs each one once, since on Windows a read of the file fails while one of
 * them replaces it. A sandcastle upgrade that words them otherwise brings the
 * collisions back.
 */
const GLOBAL_GIT_CONFIG = "git config --global ";

/**
 * Sets the global git config with a command, given its text and how to run it.
 * Its result is the run's.
 */
type GlobalGitConfigWriter = (
  command: string,
  run: () => Promise<ExecResult>,
) => Promise<ExecResult>;

/**
 * Runs each command that sets the global git config once, and different
 * commands one at a time. On Windows, git fails to read the global git
 * config while another command replaces it, and every agent call in a story's
 * sandbox sends the same commands. A command that an earlier one sent waits
 * for that run and gets its result, so once a story's first agent call has
 * set it, nothing replaces the file while the others read it. A run that
 * fails is forgotten, so the next command like it runs again.
 */
function globalGitConfigWriter(): GlobalGitConfigWriter {
  const oneAtATime = queue();
  const runs = new Map<string, Promise<ExecResult>>();
  return (command, run) => {
    const earlier = runs.get(command);
    if (earlier !== undefined) return earlier;
    const result = oneAtATime(run);
    runs.set(command, result);
    const forget = () => {
      if (runs.get(command) === result) runs.delete(command);
    };
    result.then(({ exitCode }) => {
      if (exitCode !== 0) forget();
    }, forget);
    return result;
  };
}

/** Runs the tasks it's given one at a time, in the order it's given them. */
type Queue = <T>(task: () => Promise<T>) => Promise<T>;

function queue(): Queue {
  let last: Promise<unknown> = Promise.resolve();
  return (task) => {
    const next = last.then(task);
    // A task that fails doesn't hold up the ones after it.
    last = next.catch(() => {});
    return next;
  };
}

async function openStory(options: {
  readonly shell: HostShell;
  readonly root: string;
  readonly story: string;
  readonly stubBinDir: string;
  /** Runs the commands that set the global git config, for every story. */
  readonly setGlobalGitConfig: GlobalGitConfigWriter;
  readonly onExec?: (command: string) => void;
}): Promise<IsolatedSandboxHandle> {
  const { shell, root, story, stubBinDir, setGlobalGitConfig, onExec } =
    options;
  const storyDir = path.join(root, "s", story);
  const claudeDir = path.join(storyDir, "claude");
  await mkdir(claudeDir, { recursive: true });
  const env = sandboxEnv({ shell, root, claudeDir, stubBinDir });
  const run = (command: string, runOptions: RunOptions = {}) =>
    runInShell(shell, env, command, { cwd: storyDir, ...runOptions });

  // On Windows, sh prints MSYS paths such as /tmp/sandcastle-x, which only
  // MSYS can map to host paths.
  const toHostPath = async (sandboxPath: string): Promise<string> => {
    if (process.platform !== "win32" || !sandboxPath.startsWith("/")) {
      return sandboxPath;
    }
    const result = await run(`cygpath -m ${shellQuote(sandboxPath)}`);
    if (result.exitCode !== 0) {
      throw new Error(`cygpath failed on ${sandboxPath}: ${result.stderr}`);
    }
    return result.stdout.trim();
  };

  // sandcastle clones the story branch here. Commands default to the story's
  // folder instead: on Windows, sandcastle's `rm -rf <worktreePath>` fails
  // from a shell that is inside it.
  const worktreePath = forwardSlashes(path.join(storyDir, "repo"));
  const cloneSwap = swapCloneCommand(worktreePath);

  return {
    worktreePath,
    exec: async (command, execOptions) => {
      onExec?.(command);
      if (command === cloneSwap) return swapClone(worktreePath);
      const runOptions: RunOptions = {
        ...(execOptions?.cwd === undefined
          ? {}
          : { cwd: await toHostPath(execOptions.cwd) }),
        ...(execOptions?.onLine === undefined
          ? {}
          : { onLine: execOptions.onLine }),
        ...(execOptions?.stdin === undefined
          ? {}
          : { stdin: execOptions.stdin }),
      };
      return command.startsWith(GLOBAL_GIT_CONFIG)
        ? setGlobalGitConfig(command, () => run(command, runOptions))
        : run(command, runOptions);
    },
    copyIn: async (hostPath, sandboxPath) => {
      const target = await toHostPath(sandboxPath);
      await mkdir(path.dirname(target), { recursive: true });
      await cp(hostPath, target, { recursive: true });
    },
    copyFileOut: async (sandboxPath, hostPath) => {
      const source = await toHostPath(sandboxPath);
      await mkdir(path.dirname(hostPath), { recursive: true });
      await copyFile(source, hostPath);
    },
    close: () =>
      rm(storyDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      }),
  };
}

/**
 * How sandcastle 0.19 swaps the fresh clone it makes when it opens a sandbox
 * into place, given the sandbox's worktree. On Windows, a virus scan or the
 * indexer may hold that clone for a moment, and `mv` fails at once on a
 * folder that another process holds. So the provider does the swap itself,
 * and retries. A sandcastle upgrade that words it otherwise brings the flake
 * back, and the guard test fails.
 */
const swapCloneCommand = (worktreePath: string): string =>
  `rm -rf "${worktreePath}" && mv "${worktreePath}_clone" "${worktreePath}"`;

/**
 * Swaps `<worktreePath>_clone` into place, as `swapCloneCommand` does, and
 * reports how it went as that command would.
 */
async function swapClone(worktreePath: string): Promise<ExecResult> {
  try {
    await rm(worktreePath, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
    await renameRetrying(`${worktreePath}_clone`, worktreePath);
    return { stdout: "", stderr: "", exitCode: 0 };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { stdout: "", stderr: message, exitCode: 1 };
  }
}

/**
 * How many times a rename that finds its folder locked is retried, after
 * waits that double from the first: about 5 s in all.
 */
const RENAME_RETRIES = 9;

/** The wait before a locked rename's first retry, in milliseconds. */
const FIRST_RETRY_MS = 10;

/** The codes of a file system error for a file that another process holds. */
const LOCKED = ["EPERM", "EACCES", "EBUSY"];

/** Renames a folder, and retries while another process holds it. */
async function renameRetrying(from: string, to: string): Promise<void> {
  for (let retry = 0; ; retry += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (retry === RENAME_RETRIES || !isLocked(error)) throw error;
      await sleep(FIRST_RETRY_MS * 2 ** retry);
    }
  }
}

/** Whether a file system error says another process holds the file. */
function isLocked(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    LOCKED.includes(error.code)
  );
}

/**
 * The sandbox's whole environment. Like drain's container, a sandbox sees
 * nothing of the host's environment but what it needs to run programs.
 */
function sandboxEnv(options: {
  readonly shell: HostShell;
  readonly root: string;
  readonly claudeDir: string;
  readonly stubBinDir: string;
}): Record<string, string> {
  const { shell, root, claudeDir, stubBinDir } = options;
  const home = path.join(root, "home");
  // Every sandbox shares the host's temp folder. On Windows, all the MSYS
  // programs running at a time share one /tmp: the temp folder of the one that
  // started while none ran. With a temp folder of its own, a sandbox's /tmp
  // could change between two of its commands.
  const tmp = tmpdir();
  const hostPath = process.env["PATH"] ?? "";
  return {
    ...windowsEssentials(),
    PATH: [stubBinDir, ...shell.pathDirs, hostPath].join(path.delimiter),
    HOME: home,
    USERPROFILE: home,
    TMPDIR: tmp,
    TEMP: tmp,
    TMP: tmp,
    GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    CLAUDE_CONFIG_DIR: claudeDir,
  };
}

/** The variables Windows programs need to start, git and MSYS among them. */
function windowsEssentials(): Record<string, string> {
  if (process.platform !== "win32") return {};
  const names = ["SystemRoot", "WINDIR", "SystemDrive", "ComSpec", "PATHEXT"];
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value]];
    }),
  );
}

type RunOptions = {
  readonly cwd?: string;
  readonly onLine?: (line: string) => void;
  readonly stdin?: string;
};

// The command reaches sh through the environment, never through its command
// line: Windows quotes a command line one way and MSYS parses it another.
const COMMAND_VARIABLE = "TEST_SANDBOX_COMMAND";
const RUN_COMMAND = `c=$${COMMAND_VARIABLE}; unset ${COMMAND_VARIABLE}; eval "$c"`;

function runInShell(
  shell: HostShell,
  env: Record<string, string>,
  command: string,
  options: RunOptions,
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(shell.sh, ["-c", RUN_COMMAND], {
      cwd: options.cwd,
      env: { ...env, [COMMAND_VARIABLE]: command },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let pending = "";
    const { onLine } = options;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (onLine === undefined) return;
      pending += chunk;
      let newline = pending.indexOf("\n");
      while (newline !== -1) {
        onLine(withoutCarriageReturn(pending.slice(0, newline)));
        pending = pending.slice(newline + 1);
        newline = pending.indexOf("\n");
      }
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (onLine !== undefined && pending !== "") {
        onLine(withoutCarriageReturn(pending));
      }
      resolve({ stdout, stderr, exitCode: code ?? 128 + signalNumber(signal) });
    });

    // A command may exit before it reads all of its input.
    child.stdin.on("error", () => {});
    child.stdin.end(options.stdin);
  });
}

const withoutCarriageReturn = (line: string): string =>
  line.endsWith("\r") ? line.slice(0, -1) : line;

const signalNumber = (signal: NodeJS.Signals | null): number =>
  signal === null ? 0 : constants.signals[signal];

const forwardSlashes = (hostPath: string): string =>
  hostPath.split(path.sep).join("/");

type HostShell = {
  /** The POSIX sh that runs sandbox commands. */
  readonly sh: string;
  /** Folders that go on PATH after the stub's, for sh's own tools. */
  readonly pathDirs: readonly string[];
};

let hostShellFound: Promise<HostShell> | undefined;

/**
 * POSIX hosts use /bin/sh. Windows uses Git for Windows' sh, found from git
 * itself, and never WSL's bash, which may come first on PATH.
 */
function hostShell(): Promise<HostShell> {
  hostShellFound ??= findHostShell();
  return hostShellFound;
}

async function findHostShell(): Promise<HostShell> {
  if (process.platform !== "win32") return { sh: "/bin/sh", pathDirs: [] };

  // git --exec-path prints <Git>/mingw64/libexec/git-core.
  const { stdout } = await promisify(execFile)("git", ["--exec-path"]);
  const usrBin = path.resolve(stdout.trim(), "..", "..", "..", "usr", "bin");
  const sh = path.join(usrBin, "sh.exe");
  try {
    await access(sh);
  } catch {
    throw new Error(
      `The test sandbox provider runs commands with Git for Windows' sh, and there is none at ${sh}.`,
    );
  }
  return { sh, pathDirs: [usrBin] };
}
