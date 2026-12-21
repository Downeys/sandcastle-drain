import type { LensInput } from "../../../application/contracts/agent-runner/types/lens-input.ts";
import type { Lens } from "../../../domain/agents/lens/lens.ts";
import { changesText } from "../../filled-template/changes-text.ts";
import { filledTemplate } from "../../filled-template/filled-template.ts";
import { fullChecksText } from "./full-checks-text.ts";
import { previousText } from "./previous-text.ts";

/** The folder of this agent's prompt templates. */
const PROMPTS = new URL("../prompts/", import.meta.url);

/**
 * A lens's prompt: the lenses' template, `prompts/lens.md`, with the lens,
 * its focus from `prompts/lens-<lens>.md`, the story, the changes it
 * reviews, the latest run of each full check, and what its `previous`
 * answers filled in. In a re-review, the changes are those since the
 * previous round, and its earlier findings come with the polisher's
 * dispositions.
 *
 * In the feature review, the template is `prompts/feature-review-lens.md`,
 * with the feature in place of the story, and the completeness lens's focus
 * is `prompts/feature-review-lens-completeness.md`, against the feature's
 * description.
 */
export async function lensPrompt(
  lens: Lens,
  input: LensInput,
): Promise<string> {
  const whose = "story" in input ? "story" : "feature";
  const shared = {
    lens,
    changes: changesText(input.changes, {
      whose,
      since: input.round === 1 ? "base" : "previous-round",
    }),
    fullChecks: fullChecksText(input.fullChecks),
    previous: previousText(input.earlier),
  };
  if ("story" in input) {
    const focus = await filledTemplate(PROMPTS, `lens-${lens}`, {});
    return filledTemplate(PROMPTS, "lens", {
      ...shared,
      focus: focus.trim(),
      storyTitle: input.story.title,
      storyText: input.story.text,
    });
  }
  const focus = await filledTemplate(
    PROMPTS,
    lens === "completeness"
      ? "feature-review-lens-completeness"
      : `lens-${lens}`,
    {},
  );
  return filledTemplate(PROMPTS, "feature-review-lens", {
    ...shared,
    focus: focus.trim(),
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
  });
}
