import type { Check } from "../../../../domain/checks/check/check.ts";
import type { CheckRun } from "../../../../domain/checks/check-run/check-run.ts";
import type { SetupRun } from "../../../../domain/checks/setup-run/setup-run.ts";
import type { CheckTier } from "../../../../domain/checks/check-tier/check-tier.ts";
import type { CheckRunner } from "../check-runner.ts";

/** What one run comes to: exit 0 passes. */
type ScriptedRun = { readonly exitCode: number; readonly output: string };

/** One thing a test can see the fake do. */
type FakeCheckRunnerCall =
  | {
      readonly kind: "setup-ran";
      readonly story: string;
      readonly command: string;
    }
  | {
      readonly kind: "check-ran";
      readonly story: string;
      readonly check: Check;
      readonly tier: CheckTier;
    };

/**
 * A check runner that replays a script: setup's result, which passes with
 * no output unless the script says otherwise, and each check's results, by
 * its name, in order. A check the script doesn't name passes, with no
 * output, every time. A check whose scripted results have run out throws,
 * as the test's mistake. It records each run in the call log it's given,
 * if any.
 *
 * Its runs take small, fixed times, and its logs are named as the sandcastle
 * check runner names them, numbered by `numbered`.
 */
export class FakeCheckRunner implements CheckRunner {
  readonly #story: string;
  readonly #setup: ScriptedRun;
  readonly #checks: Map<string, ScriptedRun[]>;
  readonly #numbered: () => number;
  readonly #log: { readonly push: (call: FakeCheckRunnerCall) => unknown };

  constructor({
    story,
    script = {},
    numbered,
    log,
  }: {
    /** The story's id. */
    readonly story: string;
    readonly script?: {
      readonly setup?: ScriptedRun;
      readonly checks?: Readonly<Record<string, readonly ScriptedRun[]>>;
    };
    /** The next number in the story's sandbox, which agent calls share. */
    readonly numbered: () => number;
    /** Where it records each run, if anywhere. */
    readonly log?: { readonly push: (call: FakeCheckRunnerCall) => unknown };
  }) {
    this.#story = story;
    this.#setup = script.setup ?? { exitCode: 0, output: "" };
    this.#checks = new Map(
      Object.entries(script.checks ?? {}).map(([name, runs]) => [
        name,
        [...runs],
      ]),
    );
    this.#numbered = numbered;
    this.#log = log ?? { push: () => undefined };
  }

  readonly runSetup = async (command: string): Promise<SetupRun> => {
    this.#log.push({ kind: "setup-ran", story: this.#story, command });
    return {
      command,
      ...ran(this.#setup),
      log: `${this.#story}/setup.log`,
    };
  };

  readonly runCheck = async (
    check: Check,
    tier: CheckTier,
  ): Promise<CheckRun> => {
    this.#log.push({ kind: "check-ran", story: this.#story, check, tier });
    const scripted = this.#checks.get(check.name);
    const next =
      scripted === undefined ? { exitCode: 0, output: "" } : scripted.shift();
    if (next === undefined) {
      throw new Error(
        `The fake check runner has no more runs scripted for ${check.name} in ${this.#story}.`,
      );
    }
    return {
      check,
      tier,
      ...ran(next),
      log: `${this.#story}/${this.#numbered()}-${tier}-${check.name}.log`,
    };
  };
}

/** A scripted run's time and outcome. */
function ran({ exitCode, output }: ScriptedRun) {
  return {
    startedAt: "2026-12-14T10:32:07.000Z",
    durationMs: 1_000,
    outcome:
      exitCode === 0
        ? ({ kind: "passed" } as const)
        : ({ kind: "failed", exitCode } as const),
    output,
  };
}
