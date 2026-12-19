import type { Category } from "../../../domain/category/category.ts";
import type { Evidence } from "../../../domain/finding/types/evidence.ts";
import type { Finding } from "../../../domain/finding/finding.ts";

/**
 * Findings for the polisher's prompt, or a lens's earlier findings for its
 * own, each in a block of its own with its id: the lens that found it, its
 * category and summary, the file and lines it's about, its evidence word for
 * word, and the lens's suggested fix. What a finding doesn't have is left
 * out.
 */
export function findingsText(findings: readonly Finding[]): string {
  return findings
    .map((finding) => {
      const { id, lens, category, summary, file, lines } = finding;
      const parts = [
        `The ${lens} lens found ${categoryText(category)}: ${summary}`,
      ];
      if (file !== undefined) {
        parts.push(
          `It's about \`${lines === undefined ? file : `${file}:${lines}`}\`.`,
        );
      }
      if (finding.evidence !== undefined) {
        parts.push(evidenceText(finding.evidence));
      }
      const fix =
        finding.suggestedFix === ""
          ? ""
          : `\n\nThe lens suggests: ${finding.suggestedFix}`;
      return `<finding id="${id}">\n${parts.join("\n\n")}${fix}\n</finding>`;
    })
    .join("\n\n");
}

/** A finding's category, as what the lens found. */
function categoryText(category: Category): string {
  switch (category) {
    case "acceptance gap":
      return "an acceptance gap";
    case "defect":
      return "a defect";
    case "test gap":
      return "a test gap";
    case "suggestion":
      return "a suggestion";
    case "accessibility":
      return "an accessibility problem";
    case "security":
    case "convention":
    case "design":
    case "performance":
      return `a ${category} problem`;
    default:
      throw new Error(
        `A category of an unknown kind: ${JSON.stringify(category satisfies never)}`,
      );
  }
}

/** A finding's evidence, with where its quote is from. */
function evidenceText({ source, quote }: Evidence): string {
  const from = sourceText(source);
  const ending = quote.endsWith("\n") ? "" : "\n";
  return `Its evidence, quoted from ${from}:\n\n<evidence>\n${quote}${ending}</evidence>`;
}

/** Where a finding's evidence is quoted from, after "quoted from". */
function sourceText(source: Evidence["source"]): string {
  switch (source) {
    case "code":
    case "check output":
      return source;
    case "acceptance criterion":
      return "an acceptance criterion";
    case "feature description":
      return "the feature's description";
    default:
      throw new Error(
        `An evidence source of an unknown kind: ${JSON.stringify(source satisfies never)}`,
      );
  }
}
