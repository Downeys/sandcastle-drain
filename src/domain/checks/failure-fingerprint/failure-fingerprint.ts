/**
 * A failure fingerprint (GLOSSARY.md): which checks failed and why, in a form
 * that's the same for two runs that differ only in timings, durations and
 * temp paths (ADR 0004). Each failing check, in the order the checks ran,
 * with its exit code and the lines of its output that report a failure.
 */
export type FailureFingerprint = readonly {
  /** The check's name. */
  readonly check: string;
  readonly exitCode: number;
  /** Masked, sorted, and each once. */
  readonly failures: readonly string[];
}[];
