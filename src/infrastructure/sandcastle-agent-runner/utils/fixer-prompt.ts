import type { FixerInput } from "../../../application/contracts/agent-runner/types/fixer-input.ts";
import { checksText } from "../../filled-template/checks-text.ts";
import { failingChecksText } from "./failing-checks-text.ts";
import { filledTemplate } from "../../filled-template/filled-template.ts";

/** The folder of this agent's prompt templates. */
const PROMPTS = new URL("../prompts/", import.meta.url);

/**
 * The prompt of a fix loop's first fixer call: its template,
 * `prompts/fixer.md`, with the story, the full checks and the failing
 * checks filled in. In the feature review, the template is
 * `prompts/feature-review-fixer.md`, with the feature in place of the story.
 */
export async function fixerPrompt(input: FixerInput): Promise<string> {
  const shared = {
    fullChecks: checksText(input.fullChecks),
    failingChecks: failingChecksText(input.failing),
  };
  return "story" in input
    ? filledTemplate(PROMPTS, "fixer", {
        ...shared,
        storyTitle: input.story.title,
        storyText: input.story.text,
      })
    : filledTemplate(PROMPTS, "feature-review-fixer", {
        ...shared,
        featureTitle: input.feature.title,
        featureDescription: input.feature.description,
      });
}
