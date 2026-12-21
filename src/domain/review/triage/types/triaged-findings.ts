import type { Finding } from "../../finding/finding.ts";

/** Where triage (GLOSSARY.md) routed each of a review round's findings. */
export type TriagedFindings = {
  /** The findings the polisher resolves, in order. */
  readonly polisher: readonly Finding[];
  /** The findings left for a person to decide on, in order. */
  readonly deferred: readonly Finding[];
  /**
   * The findings dropped, in order, and why: `no-evidence` for a finding
   * that cites none, and `suggestion` for a suggestion.
   */
  readonly dropped: readonly {
    readonly finding: Finding;
    readonly because: "no-evidence" | "suggestion";
  }[];
};
