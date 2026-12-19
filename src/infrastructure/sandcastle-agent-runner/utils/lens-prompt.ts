import type { LensInput } from "../../../application/contracts/agent-runner/types/lens-input.ts";
import type { Lens } from "../../../domain/lens/lens.ts";
import { changesText } from "./changes-text.ts";
import { filledTemplate } from "./filled-template.ts";
import { fullChecksText } from "./full-checks-text.ts";
import { previousText } from "./previous-text.ts";

/**
 * A lens's prompt: the lenses' template, `prompts/lens.md`, with the lens,
 * its focus from `prompts/lens-<lens>.md`, the story, the changes it
 * reviews, the latest run of each full check, and what its `previous`
 * answers filled in. In a re-review, the changes are those since the
 * previous round, and its earlier findings come with the polisher's
 * dispositions.
 */
export async function lensPrompt(
  lens: Lens,
  input: LensInput,
): Promise<string> {
  const focus = await filledTemplate(`lens-${lens}`, {});
  return filledTemplate("lens", {
    lens,
    focus: focus.trim(),
    storyTitle: input.story.title,
    storyText: input.story.text,
    changes: changesText(input.changes, {
      whose: "story",
      since: input.round === 1 ? "base" : "previous-round",
    }),
    fullChecks: fullChecksText(input.fullChecks),
    previous: previousText(input.earlier),
  });
}
