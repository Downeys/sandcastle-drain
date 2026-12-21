import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";

/** The polisher's disposition that it declined this finding. */
export function declinedIt({ id }: Finding): Disposition {
  return {
    findingId: id,
    outcome: "declined",
    reason: `${id} would add scope.`,
  };
}
