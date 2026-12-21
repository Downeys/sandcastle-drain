import type { NeedsHuman } from "../../drains/needs-human/needs-human.ts";

/**
 * What the feature review (GLOSSARY.md, ADR 0004) came to: its polish landed
 * on the feature branch, there was nothing to land, or it needs a human, and
 * why. Nothing lands while it needs a human.
 */
export type FeatureReviewOutcome =
  | { readonly kind: "landed" }
  | { readonly kind: "nothing-to-land" }
  | NeedsHuman;
