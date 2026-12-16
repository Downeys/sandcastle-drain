import type { CheckRun } from "../check-run/check-run.ts";

/**
 * One run of the target repo's setup (GLOSSARY.md) in a story's sandbox, with
 * its exit code and output.
 */
export type SetupRun = {
  /** The setup's shell command. */
  readonly command: string;
  /** When the run started, in ISO 8601 UTC. */
  readonly startedAt: string;
  readonly durationMs: number;
  readonly outcome: CheckRun["outcome"];
  /** As a check run's. */
  readonly output: string;
  /** The run's log, as a POSIX path from the drain's folder, such as `ledger/setup.log`. */
  readonly log: string;
};
