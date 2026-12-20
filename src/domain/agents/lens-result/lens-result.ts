import type { Finding } from "../../review/finding/finding.ts";

/** A lens's structured result (GLOSSARY.md, ADR 0005). */
export type LensResult = {
  /** Its findings, in the order it reported them. */
  readonly findings: readonly Finding[];
  /**
   * What became of each of its findings from the round before, by id, in a
   * re-review. Empty in a story's first review round.
   */
  readonly previous: readonly {
    readonly id: string;
    readonly resolved: boolean;
  }[];
};
