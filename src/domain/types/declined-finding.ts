import type { Finding } from "../finding/finding.ts";

/**
 * A finding routed to the polisher that it declined to fix, with its reason,
 * left for a person to decide on (GLOSSARY.md).
 */
export type DeclinedFinding = {
  readonly finding: Finding;
  /** Why the polisher declined to fix it. */
  readonly reason: string;
};
