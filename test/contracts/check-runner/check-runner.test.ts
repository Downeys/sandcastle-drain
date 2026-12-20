// The CheckRunner contract's suite (.claude/rules/testing.md): every check
// runner gives back the same exit code and output for a check.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createSandbox } from "@ai-hero/sandcastle";
import { describe, expect, onTestFinished, test } from "vitest";
import type { CheckRunner } from "../../../src/application/contracts/check-runner/check-runner.ts";
import { FakeCheckRunner } from "../../../src/application/contracts/check-runner/fakes/fake-check-runner.ts";
import type { Check } from "../../../src/domain/checks/check/check.ts";
import type { CheckTier } from "../../../src/domain/checks/check-tier/check-tier.ts";
import { SandcastleCheckRunner } from "../../../src/infrastructure/sandcastle-check-runner/sandcastle-check-runner.ts";
import { createTestSandboxProvider } from "../../test-sandbox-provider/test-sandbox-provider.ts";
import { createScratchRepo } from "../../utils/scratch-repo.ts";
import { tempFolder } from "../../utils/temp-folder.ts";

/** What a command comes to, as a test expects it. */
type Result = { readonly exitCode: number; readonly output: string };

/** The setup and checks a test runs, in order, and what each comes to. */
type Arrangement = {
  readonly setup?: { readonly command: string; readonly result: Result };
  readonly checks: readonly {
    readonly check: Check;
    readonly tier: CheckTier;
    readonly result: Result;
  }[];
};

type Implementation = {
  readonly name: string;
  /**
   * A check runner in the ledger story's sandbox, numbering its check runs
   * from 1. A runner that runs no command gives each check's result in turn.
   */
  readonly arrange: (arrangement: Arrangement) => Promise<CheckRunner>;
};

const STORY_BRANCH = "story/accounting/ledger";

/** A file that's on the story branch, and not on main. */
const STORY_FILE = { name: "story.txt", text: "The story branch's own.\n" };

const implementations: readonly Implementation[] = [
  {
    name: "FakeCheckRunner",
    arrange: async ({ setup, checks }) => {
      const scripted: Record<string, Result[]> = {};
      for (const { check, result } of checks) {
        (scripted[check.name] ??= []).push(result);
      }
      let runs = 0;
      return new FakeCheckRunner({
        story: "ledger",
        script: {
          ...(setup === undefined ? {} : { setup: setup.result }),
          checks: scripted,
        },
        numbered: () => (runs += 1),
      });
    },
  },
  {
    name: "SandcastleCheckRunner",
    arrange: async () => (await sandcastleRunner()).runner,
  },
];

// Windows runs every sandbox command through Git for Windows' sh, which is slow to start.
const SANDBOX_TIMEOUT = 60_000;

/** When the runner's clock starts. Each read moves it on 250 ms. */
const CLOCK_START = "2026-12-16T07:03:22.000Z";

const checkScenarios: readonly {
  readonly name: string;
  readonly run: string;
  readonly result: Result;
  /** The output every runner gives, where it may differ in its details. */
  readonly output?: unknown;
}[] = [
  {
    name: "passes when its command exits 0, with its output",
    run: "echo all 3 tests pass",
    result: { exitCode: 0, output: "all 3 tests pass\n" },
  },
  {
    name: "fails with its command's exit code, and the output before it exited",
    run: 'echo "FAIL adds" && exit 3\necho never',
    result: { exitCode: 3, output: "FAIL adds\n" },
  },
  {
    name: "gives its command's stdout and stderr together, in the order they were written",
    run: "echo one && echo two >&2 && echo three",
    result: { exitCode: 0, output: "one\ntwo\nthree\n" },
  },
  {
    name: "fails with 127 when its command isn't there",
    run: "drain-no-such-command --check",
    result: {
      exitCode: 127,
      output: "sh: drain-no-such-command: command not found\n",
    },
    output: expect.stringContaining("drain-no-such-command"),
  },
  {
    name: "runs in the story's copy of its code",
    run: `cat ${STORY_FILE.name}`,
    result: { exitCode: 0, output: STORY_FILE.text },
  },
  {
    name: "runs each line of a command of several",
    run: "echo one\necho two",
    result: { exitCode: 0, output: "one\ntwo\n" },
  },
  {
    name: "gives its output without colours, with LF line ends, and with each progress line at its last state",
    run: String.raw`printf '\033[31mFAIL\033[0m adds\r\n10%%\r50%%\r100%%\n'; printf 'done\r\r\n'; exit 1`,
    result: { exitCode: 1, output: "FAIL adds\n100%\ndone\n" },
  },
];

describe.each(implementations)("$name", ({ arrange }) => {
  test.each(checkScenarios)(
    "a check $name",
    async ({ run, result, output }) => {
      const check = { name: "tests", command: run };
      const runner = await arrange({
        checks: [{ check, tier: "full", result }],
      });

      const checkRun = await runner.runCheck(check, "full");

      expect(checkRun).toMatchObject({
        check,
        tier: "full",
        outcome:
          result.exitCode === 0
            ? { kind: "passed" }
            : { kind: "failed", exitCode: result.exitCode },
        output: output ?? result.output,
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a setup that passes gives its output",
    async () => {
      const setup = {
        command: "echo installed 12 packages",
        result: { exitCode: 0, output: "installed 12 packages\n" },
      };
      const runner = await arrange({ setup, checks: [] });

      expect(await runner.runSetup(setup.command)).toMatchObject({
        command: setup.command,
        outcome: { kind: "passed" },
        output: "installed 12 packages\n",
        log: "ledger/setup.log",
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a setup that fails gives its exit code and output",
    async () => {
      const setup = {
        command: 'echo "npm ERR! no package.json" >&2 && exit 254',
        result: { exitCode: 254, output: "npm ERR! no package.json\n" },
      };
      const runner = await arrange({ setup, checks: [] });

      expect(await runner.runSetup(setup.command)).toMatchObject({
        command: setup.command,
        outcome: { kind: "failed", exitCode: 254 },
        output: "npm ERR! no package.json\n",
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "a check sees the ignored files that setup made",
    async () => {
      const setup = {
        command: "mkdir -p node_modules && echo ready > node_modules/.setup",
        result: { exitCode: 0, output: "" },
      };
      const check = { name: "tests", command: "cat node_modules/.setup" };
      const runner = await arrange({
        setup,
        checks: [
          { check, tier: "full", result: { exitCode: 0, output: "ready\n" } },
        ],
      });

      await runner.runSetup(setup.command);
      const checkRun = await runner.runCheck(check, "full");

      expect(checkRun).toMatchObject({
        outcome: { kind: "passed" },
        output: "ready\n",
      });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "names each check run's log for its story, its number in the sandbox, its tier and its check",
    async () => {
      const lint = { name: "lint", command: "echo linted" };
      const tests = { name: "unit-tests", command: "echo tested" };
      const runner = await arrange({
        checks: [
          { check: lint, tier: "fast", result: { exitCode: 0, output: "" } },
          { check: tests, tier: "full", result: { exitCode: 0, output: "" } },
          { check: tests, tier: "full", result: { exitCode: 0, output: "" } },
        ],
      });

      const logs = [
        await runner.runCheck(lint, "fast"),
        await runner.runCheck(tests, "full"),
        await runner.runCheck(tests, "full"),
      ].map(({ log }) => log);

      expect(logs).toEqual([
        "ledger/1-fast-lint.log",
        "ledger/2-full-unit-tests.log",
        "ledger/3-full-unit-tests.log",
      ]);
    },
    SANDBOX_TIMEOUT,
  );
});

describe("SandcastleCheckRunner, at the edge", () => {
  test(
    "writes each run's output to its log in the story run's logs, and setup's to setup.log",
    async () => {
      const { runner, logs } = await sandcastleRunner();

      await runner.runSetup("echo installed");
      const failing = await runner.runCheck(
        {
          name: "tests",
          command: String.raw`printf 'FAIL\033[0m adds\r\n'; exit 1`,
        },
        "full",
      );
      await runner.runCheck({ name: "lint", command: "true" }, "fast");

      expect({
        setup: await readFile(path.join(logs, "ledger", "setup.log"), "utf8"),
        tests: await readFile(
          path.join(logs, ...failing.log.split("/")),
          "utf8",
        ),
        lint: await readFile(
          path.join(logs, "ledger", "2-fast-lint.log"),
          "utf8",
        ),
      }).toEqual({ setup: "installed\n", tests: "FAIL adds\n", lint: "" });
    },
    SANDBOX_TIMEOUT,
  );

  test(
    "times each run by its clock, read right before and right after it",
    async () => {
      const { runner } = await sandcastleRunner();

      const setup = await runner.runSetup("true");
      const check = await runner.runCheck(
        { name: "tests", command: "true" },
        "full",
      );

      expect(
        [setup, check].map(({ startedAt, durationMs }) => ({
          startedAt,
          durationMs,
        })),
      ).toEqual([
        { startedAt: CLOCK_START, durationMs: 250 },
        { startedAt: "2026-12-16T07:03:22.500Z", durationMs: 250 },
      ]);
    },
    SANDBOX_TIMEOUT,
  );
});

/**
 * A SandcastleCheckRunner in a sandbox of the ledger story's branch, which
 * holds a file of its own, on a scratch repo whose main ignores
 * `node_modules/`. The sandbox closes when the test finishes.
 */
async function sandcastleRunner(): Promise<{
  readonly runner: SandcastleCheckRunner;
  /** The drain's folder, which holds the story run's logs. */
  readonly logs: string;
}> {
  const repo = await createScratchRepo();
  await writeFile(path.join(repo.path, ".gitignore"), "node_modules/\n");
  await repo.git("add", ".gitignore");
  await repo.git("commit", "--quiet", "--message", "chore: ignore modules");
  await repo.git("switch", "--quiet", "--create", STORY_BRANCH);
  await writeFile(path.join(repo.path, STORY_FILE.name), STORY_FILE.text);
  await repo.git("add", STORY_FILE.name);
  await repo.git("commit", "--quiet", "--message", "feat(ledger): start");
  await repo.git("switch", "--quiet", "main");
  const sandboxProvider = await createTestSandboxProvider({
    root: await tempFolder("drain-root-"),
    // No agent runs, so no stub `claude` either.
    stubBinDir: await tempFolder("drain-bin-"),
  });
  const sandbox = await createSandbox({
    branch: STORY_BRANCH,
    cwd: repo.path,
    sandbox: sandboxProvider.forStory("ledger"),
  });
  // Registered after the temp folders, so it runs before they are removed.
  onTestFinished(async () => {
    await sandbox.close();
  });
  const logs = path.join(repo.path, ".sandcastle-drain", "runs", "test-drain");
  let runs = 0;
  return {
    runner: new SandcastleCheckRunner({
      sandbox,
      story: "ledger",
      logs: path.join(logs, "ledger"),
      now: tickingClock(),
      numbered: () => (runs += 1),
    }),
    logs,
  };
}

/** A clock that reads CLOCK_START, then moves on 250 ms each time it's read. */
function tickingClock(): () => Date {
  let next = Date.parse(CLOCK_START);
  return () => {
    const now = new Date(next);
    next += 250;
    return now;
  };
}
