import type { SquashCommit } from "./squash-commit.ts";
import type { StoryRunOutcome } from "../../drains/story-run-outcome/story-run-outcome.ts";
import type { Story } from "../../work/story/story.ts";

/**
 * The squash commit of a drained story (ADR 0006). Its subject is the one the
 * implementer proposes, or else the story's title, and its body is the
 * implementer's summary.
 */
export function squashCommitFor(
  story: Story,
  drained: Extract<StoryRunOutcome, { kind: "drained" }>,
): SquashCommit {
  return {
    kind: "story",
    story: story.id,
    // A title in YAML can run over several lines. A subject is one.
    subject: drained.subject ?? story.title.replaceAll(/\s+/g, " ").trim(),
    summary: drained.summary,
  };
}
