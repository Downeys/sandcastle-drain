import type { EarlierFinding } from "../../../domain/review/re-review/types/earlier-finding.ts";
import { findingsText } from "../../filled-template/findings-text.ts";

/**
 * What a lens's prompt says of its `previous`: that it stays empty, for a
 * lens with no earlier findings, or else each earlier finding in its block,
 * with what the polisher did with it, and the rule that `previous` answers
 * each exactly once (ADR 0005).
 */
export function previousText(earlier: readonly EarlierFinding[]): string {
  if (earlier.length === 0) return "`previous` stays empty.";
  const rule =
    "The previous review round sent these findings of yours to the polisher. Answer each exactly once in `previous`, by its id: `resolved` is true when the code now resolves it, and false when it doesn't. Don't report them again among `findings`.";
  const each = earlier.map(({ finding, disposition }) => {
    const did = disposition.outcome === "fixed" ? "fixed" : "declined";
    return `${findingsText([finding])}\n\nThe polisher ${did} it: ${disposition.reason}`;
  });
  return [rule, ...each].join("\n\n");
}
