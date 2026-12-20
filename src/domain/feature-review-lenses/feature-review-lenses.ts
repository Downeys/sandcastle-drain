import type { Lens } from "../lens/lens.ts";
import type { NotApplicableLens } from "../types/not-applicable-lens.ts";

/**
 * Which of the config's lenses review the whole feature in the feature
 * review, in the config's order (ADR 0004): every one but UI/UX, which
 * reviews only a story's UI files.
 */
export function featureReviewLenses(lenses: readonly Lens[]): {
  readonly applying: readonly Lens[];
  readonly notApplicable: readonly NotApplicableLens[];
} {
  return {
    applying: lenses.filter((lens) => lens !== "ui-ux"),
    notApplicable: lenses
      .filter((lens) => lens === "ui-ux")
      .map((lens) => ({ lens, because: "not-in-feature-review" })),
  };
}
