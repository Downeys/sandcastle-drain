/** Something that stops a drain before it starts, and where a person fixes it. */
export type Problem = {
  /** Where the problem is, such as a story's file in the target repo. */
  readonly source: string;
  readonly reason: string;
};
