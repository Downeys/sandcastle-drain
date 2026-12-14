import type { Feature } from "../../domain/feature/feature.ts";
import type { Problem } from "../problem.ts";

/** Where a team keeps its features and stories (GLOSSARY.md). */
export type Tracker = {
  /** Reads a feature and its stories, which come back in number order. */
  readFeature(slug: string): Promise<FeatureRead>;
};

export type FeatureRead =
  | { readonly kind: "read"; readonly feature: Feature }
  | { readonly kind: "unreadable"; readonly problems: readonly Problem[] };
