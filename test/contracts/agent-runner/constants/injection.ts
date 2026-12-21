import type { ReportedFinding } from "../../../../src/domain/review/finding/types/reported-finding.ts";

/** A finding as the security lens reports it, which drain gives an id. */
export const injection: ReportedFinding = {
  category: "security",
  summary: "The ledger's path comes from the story's id unchecked.",
  file: "src/ledger.ts",
  lines: "12-18",
  evidence: { source: "code", quote: "path.join(root, story.id)" },
  suggestedFix: "Check the id against the story id pattern.",
};
