import type { Finding } from "../../../../src/domain/review/finding/finding.ts";
import { injection } from "./injection.ts";

/** The findings that triage routes to the ledger story's polisher. */
export const ROUTED: readonly Finding[] = [
  { ...injection, id: "security-1", lens: "security" },
  {
    id: "conventions-1",
    lens: "conventions",
    category: "convention",
    summary: "The ledger's writer isn't named for the glossary's term.",
    file: "ledger.txt",
    evidence: { source: "code", quote: "one line" },
    suggestedFix: "",
  },
];
