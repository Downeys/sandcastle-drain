import type { Finding } from "../finding/finding.ts";
import type { ReportedFinding } from "../finding/types/reported-finding.ts";
import type { Lens } from "../lens/lens.ts";

/**
 * A lens's findings as drain knows them: each with the lens, and an id of
 * the lens's name and its number, counting from `from` in the order the lens
 * reported them. A story's first round counts from 1, and a later round on
 * from the round before, so every id is unique in its story run.
 */
export function identifiedFindings(
  lens: Lens,
  reported: readonly ReportedFinding[],
  { from }: { readonly from: number },
): Finding[] {
  return reported.map((finding, index) => ({
    id: `${lens}-${from + index}`,
    lens,
    ...finding,
  }));
}
