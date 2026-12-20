import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";

/** The polisher's disposition that it fixed this finding. */
export function fixedIt({ id }: Finding): Disposition {
  return { findingId: id, outcome: "fixed", reason: `Fixed ${id}.` };
}
