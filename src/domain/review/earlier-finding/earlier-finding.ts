import type { Disposition } from "../disposition/disposition.ts";
import type { Finding } from "../finding/finding.ts";

/**
 * An earlier finding (GLOSSARY.md): a lens's finding that the previous review
 * round sent to the polisher, with the polisher's disposition of it. A
 * re-running lens is told of each, and answers whether it's resolved in its
 * result's `earlier`.
 */
export type EarlierFinding = {
  readonly finding: Finding;
  readonly disposition: Disposition;
};
