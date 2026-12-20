import type { Evidence } from "../../domain/review/finding/types/evidence.ts";

/**
 * Where a finding's evidence is quoted from, after "quoted from", such as
 * `code` or `an acceptance criterion`.
 */
export function evidenceSourceText(source: Evidence["source"]): string {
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
