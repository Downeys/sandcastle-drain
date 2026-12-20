import type { Check } from "../check/check.ts";
import type { CheckTier } from "../check-tier/check-tier.ts";

/**
 * A check run (GLOSSARY.md): one run of one check in a story's sandbox, with
 * its exit code and output (ADR 0004).
 */
export type CheckRun = {
  readonly check: Check;
  /** The check tier the check was run as. */
  readonly tier: CheckTier;
  /** When the run started, in ISO 8601 UTC. */
  readonly startedAt: string;
  readonly durationMs: number;
  readonly outcome:
    | { readonly kind: "passed" }
    | { readonly kind: "failed"; readonly exitCode: number };
  /**
   * What the check printed, stdout and stderr together, without colours and
   * with LF line ends.
   */
  readonly output: string;
  /**
   * The run's log, which holds its output, as a POSIX path from the drain's
   * folder, such as `ledger/2-full-tests.log`.
   */
  readonly log: string;
};
