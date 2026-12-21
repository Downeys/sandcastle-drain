import type { CheckRun } from "../../../../src/domain/checks/check-run/check-run.ts";
import { CLOCK_START } from "../constants/clock-start.ts";
import { FULL_CHECKS } from "../constants/full-checks.ts";

/** A full check's run that failed with this exit code and output. */
export function failingRun(
  name: string,
  exitCode: number,
  output: string,
): CheckRun {
  const check = FULL_CHECKS.find((each) => each.name === name);
  if (check === undefined) throw new Error(`No full check named ${name}.`);
  return {
    check,
    tier: "full",
    startedAt: CLOCK_START,
    durationMs: 1_000,
    outcome: { kind: "failed", exitCode },
    output,
    log: `ledger/1-full-${name}.log`,
  };
}
