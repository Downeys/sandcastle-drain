import type { Feature } from "../../domain/work/feature/feature.ts";
import type { Story } from "../../domain/work/story/story.ts";

/** The accounting feature, with these stories. */
export function feature(stories: readonly Story[]): Feature {
  return {
    slug: "accounting",
    title: "Accounting",
    description: "Keep count.",
    stories,
  };
}
