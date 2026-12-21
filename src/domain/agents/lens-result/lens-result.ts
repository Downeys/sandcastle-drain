import type { Finding } from "../../review/finding/finding.ts";

/** A lens's structured result (GLOSSARY.md, ADR 0005). */
export type LensResult = {
  /** Its findings, in the order it reported them. */
  readonly findings: readonly Finding[];
  /**
   * Its answer to each of its earlier findings (GLOSSARY.md), by id, in a
   * re-review: whether the code now resolves it. Empty in a story's first
   * review round.
   */
  readonly earlier: readonly {
    readonly id: string;
    readonly resolved: boolean;
  }[];
};
