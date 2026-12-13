/** The states a story moves through (GLOSSARY.md). */
export const STORY_STATUSES = [
  "draft",
  "ready",
  "in-progress",
  "drained",
  "needs-human",
] as const;

export type StoryStatus = (typeof STORY_STATUSES)[number];

/** One slice of a feature, judged by its acceptance criteria. */
export type Story = {
  /** The story's slug, unique in its feature. */
  readonly id: string;
  /** Sets reading order, and breaks ties in the drain order. */
  readonly number: number;
  readonly title: string;
  readonly status: StoryStatus;
  /** The ids of the stories in the same feature that must be drained first. */
  readonly dependencies: readonly string[];
  /** The story's whole text, its acceptance criteria included. */
  readonly text: string;
  readonly acceptanceCriteria: readonly [string, ...string[]];
  /** Where a person finds the story, such as its file in the target repo. */
  readonly source: string;
};
