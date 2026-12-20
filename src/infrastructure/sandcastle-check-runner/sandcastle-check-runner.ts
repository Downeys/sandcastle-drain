import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { Sandbox } from "@ai-hero/sandcastle";
import type { CheckRunner } from "../../application/contracts/check-runner/check-runner.ts";
import type { Check } from "../../domain/checks/check/check.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import type { SetupRun } from "../../domain/checks/setup-run/setup-run.ts";
import type { CheckTier } from "../../domain/checks/check-tier/check-tier.ts";

/**
 * Runs the target repo's setup and checks in a story's sandcastle sandbox,
 * in the story's clone (ADR 0004). `Sandbox.exec` syncs nothing back, so no
 * run changes the story branch on the host.
 *
 * Each command runs in a subshell, with its stderr merged into its stdout,
 * so its output keeps the order it was written in, and an `exit` or a `cd`
 * in it ends with it. The output goes in the story run's logs: setup's as
 * `setup.log`, and each check run's as `<n>-<tier>-<check>.log`, where `n`
 * is its number among the sandbox's agent calls and check runs.
 */
export class SandcastleCheckRunner implements CheckRunner {
  readonly #sandbox: Sandbox;
  readonly #story: string;
  readonly #logs: string;
  readonly #now: () => Date;
  readonly #numbered: () => number;

  constructor({
    sandbox,
    story,
    logs,
    now,
    numbered,
  }: {
    readonly sandbox: Sandbox;
    /** The story's id. */
    readonly story: string;
    /** The story run's logs folder, in the drain's folder. It's made when a log is first written. */
    readonly logs: string;
    /** The clock that times each run. */
    readonly now: () => Date;
    /** The next number in the sandbox, which agent calls share. */
    readonly numbered: () => number;
  }) {
    this.#sandbox = sandbox;
    this.#story = story;
    this.#logs = logs;
    this.#now = now;
    this.#numbered = numbered;
  }

  readonly runSetup = async (command: string): Promise<SetupRun> => ({
    command,
    ...(await this.#run(command, "setup.log")),
  });

  readonly runCheck = async (
    check: Check,
    tier: CheckTier,
  ): Promise<CheckRun> => ({
    check,
    tier,
    ...(await this.#run(
      check.command,
      `${this.#numbered()}-${tier}-${check.name}.log`,
    )),
  });

  /**
   * Runs a command, timed by the runner's clock, which it reads right before
   * and right after, and writes its output to this log.
   */
  async #run(
    command: string,
    log: string,
  ): Promise<Omit<CheckRun, "check" | "tier">> {
    const started = this.#now();
    const { stdout, stderr, exitCode } = await this.#sandbox.exec(
      `(\n${command}\n) 2>&1`,
    );
    const ended = this.#now();
    // Only the shell's own complaints, such as a command it can't parse,
    // reach stderr.
    const output = cleaned(stdout + stderr);
    await mkdir(this.#logs, { recursive: true });
    await writeFile(path.join(this.#logs, log), output);
    return {
      startedAt: started.toISOString(),
      durationMs: ended.getTime() - started.getTime(),
      outcome:
        exitCode === 0 ? { kind: "passed" } : { kind: "failed", exitCode },
      output,
      log: `${this.#story}/${log}`,
    };
  }
}

/**
 * Output as a person reads it in a terminal: without colours or other
 * control sequences, with LF line ends, and with each line that a lone CR
 * redrew, such as a progress bar, at its last state.
 */
function cleaned(output: string): string {
  return stripVTControlCharacters(output)
    .split(/\r?\n/u)
    .map(
      (line) =>
        line
          .split("\r")
          .filter((state) => state !== "")
          .at(-1) ?? "",
    )
    .join("\n");
}
