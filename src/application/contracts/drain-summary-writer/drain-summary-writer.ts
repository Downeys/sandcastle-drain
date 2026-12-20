import type { DrainSummary } from "../../../domain/accounting/drain-summary/drain-summary.ts";

/** Writes a drain's summary (GLOSSARY.md, ADR 0008) where a person reads it. */
export type DrainSummaryWriter = {
  /**
   * Writes the summary over any earlier one, and gives back where a person
   * finds it, from the target repo's root. A write that fails throws, and
   * stops the drain.
   */
  readonly write: (summary: DrainSummary) => Promise<{ readonly path: string }>;
};
