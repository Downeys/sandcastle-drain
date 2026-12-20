import type { CheckRun } from "../../../../domain/checks/check-run/check-run.ts";

/**
 * What a later fixer call in a fix loop resumes, and what it is told
 * (ADR 0004).
 */
export type FixerResume = {
  /** The session of the fix loop's previous fixer call. */
  readonly session: string;
  /** The latest round's full check runs that failed, in order. */
  readonly failing: readonly CheckRun[];
};
