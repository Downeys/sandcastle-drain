import type { Story } from "../story/story.ts";

/** A goal delivered as one branch, made of stories. */
export type Feature = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  /** In number order. */
  readonly stories: readonly Story[];
};
