import type { Lens } from "../../domain/agents/lens/lens.ts";
import type { Category } from "../../domain/review/category/category.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";

/**
 * A lens's finding, numbered as drain numbers it, about `ledger.txt` unless
 * it names another file, and with evidence unless it's unproven.
 */
export function finding(
  lens: Lens,
  n: number,
  category: Category,
  {
    file = "ledger.txt",
    proven = true,
  }: { file?: string; proven?: boolean } = {},
): Finding {
  return {
    id: `${lens}-${n}`,
    lens,
    category,
    summary: `The ${lens} lens's finding ${n}.`,
    file,
    ...(proven
      ? { evidence: { source: "code", quote: "lines.slice(0, -1)" } }
      : {}),
    suggestedFix: "",
  };
}
