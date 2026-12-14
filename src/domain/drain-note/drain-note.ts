import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";

/**
 * The drain note (GLOSSARY.md) for how a story run ended: where a drained
 * story's work landed, or why the story needs a human and which story
 * branch to look at.
 */
export function drainNote(
  outcome: StoryRunOutcome,
  {
    storyBranch,
    featureBranch,
  }: { readonly storyBranch: string; readonly featureBranch: string },
): string {
  switch (outcome.kind) {
    case "drained":
      return `Drained onto ${featureBranch}.`;
    case "needs-human":
      return `Needs a human: ${outcome.reason} (see ${storyBranch})`;
    default:
      throw new Error(
        `A story run outcome of an unknown kind: ${JSON.stringify(outcome satisfies never)}`,
      );
  }
}
