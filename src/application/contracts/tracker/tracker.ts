import type { FeatureRead } from "./types/feature-read.ts";

/** Where a team keeps its features and stories (GLOSSARY.md). */
export type Tracker = {
  /** Reads a feature and its stories, which come back in number order. */
  readFeature(slug: string): Promise<FeatureRead>;
};
