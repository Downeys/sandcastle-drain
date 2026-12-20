import type { Story } from "../../../../domain/work/story/story.ts";

/**
 * What an agent works on: a story, on its story branch, or in the feature
 * review, the whole feature, on the feature review's branch (ADR 0004).
 */
export type StoryOrFeature =
  | {
      /** The story whose work is on the story branch. */
      readonly story: Story;
    }
  | {
      /** The feature whose stories the feature review reviews together. */
      readonly feature: {
        readonly title: string;
        readonly description: string;
      };
    };
