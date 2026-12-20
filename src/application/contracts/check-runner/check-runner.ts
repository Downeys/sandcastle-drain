import type { Check } from "../../../domain/checks/check/check.ts";
import type { CheckRun } from "../../../domain/checks/check-run/check-run.ts";
import type { SetupRun } from "../../../domain/checks/setup-run/setup-run.ts";
import type { CheckTier } from "../../../domain/checks/check-tier/check-tier.ts";

/**
 * Runs the target repo's setup and checks in one story's sandbox, on the
 * story's copy of its code (ADR 0004). A command that fails is a run that
 * failed, with its exit code. Only a sandbox that's broken throws.
 *
 * Each run's output is its stdout and stderr together, without colours, with
 * LF line ends, and with each progress line at its last state. It's saved as
 * the run's log in the drain's folder (ADR 0008).
 */
export type CheckRunner = {
  /** Runs the setup, whose files, ignored ones included, later runs see. */
  readonly runSetup: (command: string) => Promise<SetupRun>;
  /** Runs one check, as one of the check tier's. */
  readonly runCheck: (check: Check, tier: CheckTier) => Promise<CheckRun>;
};
