/** A story whose squash commit is on a branch, and the summary it landed with. */
export type LandedStory = {
  /** The story's id, from the squash commit's `Drain-Story` trailer. */
  readonly story: string;
  readonly summary: string;
};
