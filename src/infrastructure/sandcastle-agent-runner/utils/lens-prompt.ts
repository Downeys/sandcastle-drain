import type { LensInput } from "../../../application/contracts/agent-runner/types/lens-input.ts";
import type { Lens } from "../../../domain/lens/lens.ts";
import { changesText } from "./changes-text.ts";
import { filledTemplate } from "./filled-template.ts";
import { fullChecksText } from "./full-checks-text.ts";

/**
 * A lens's prompt: the lenses' template, `prompts/lens.md`, with the lens,
 * its focus from `prompts/lens-<lens>.md`, the story, its changes and the
 * latest run of each full check filled in.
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
    changes: changesText(input.changes),
    fullChecks: fullChecksText(input.fullChecks),
  });
}
