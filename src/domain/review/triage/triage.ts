import type { Finding } from "../finding/finding.ts";
import type { TriagedFindings } from "./types/triaged-findings.ts";

/**
 * Triage (GLOSSARY.md, ADR 0005): routes each finding by its category, in
 * code, keeping their order.
 *
 * - to the polisher: acceptance gap, defect, security, convention, test gap,
 *   and design in one of the story's changed files
 * - deferred to a person: accessibility, performance, and design in any
 *   other file, or in none
 * - dropped: suggestion, and any finding without evidence, or whose quote
 *   is blank
 */
export function triage(
  findings: readonly Finding[],
  /** The story's changed files, as POSIX paths from the repo's root. */
  changedFiles: readonly string[],
): TriagedFindings {
  const changed = new Set(changedFiles);
  const polisher: Finding[] = [];
  const deferred: Finding[] = [];
  const dropped: TriagedFindings["dropped"][number][] = [];
  for (const finding of findings) {
    if ((finding.evidence?.quote.trim() ?? "") === "") {
      dropped.push({ finding, because: "no-evidence" });
      continue;
    }
    switch (finding.category) {
      case "acceptance gap":
      case "defect":
      case "security":
      case "convention":
      case "test gap":
        polisher.push(finding);
        break;
      case "design":
        if (finding.file !== undefined && changed.has(finding.file)) {
          polisher.push(finding);
        } else {
          deferred.push(finding);
        }
        break;
      case "accessibility":
      case "performance":
        deferred.push(finding);
        break;
      case "suggestion":
        dropped.push({ finding, because: "suggestion" });
        break;
      default:
        throw new Error(
          `A finding of an unknown category: ${JSON.stringify(finding.category satisfies never)}`,
        );
    }
  }
  return { polisher, deferred, dropped };
}
