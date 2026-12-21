import type { ImplementerInput } from "../../../application/contracts/agent-runner/types/implementer-input.ts";
import { fastChecksText } from "../../filled-template/fast-checks-text.ts";
import { filledTemplate } from "../../filled-template/filled-template.ts";

/** The folder of this agent's prompt templates. */
const PROMPTS = new URL("../prompts/", import.meta.url);

/**
 * The implementer's prompt: its template, `prompts/implementer.md`, with the
 * feature, the story, the drained stories and the fast checks filled in.
 */
export async function implementerPrompt(
  input: ImplementerInput,
): Promise<string> {
  return filledTemplate(PROMPTS, "implementer", {
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
    drainedStories: drainedStories(input.drainedStories),
    storyTitle: input.story.title,
    storyText: input.story.text,
    fastChecks: fastChecksText(input.fastChecks),
  });
}

function drainedStories(stories: ImplementerInput["drainedStories"]): string {
  if (stories.length === 0) return "None yet.";
  return stories
    .map(({ title, summary }) => `## ${title}\n\n${summary}`)
    .join("\n\n");
}
