import type { PolisherInput } from "../../../application/contracts/agent-runner/types/polisher-input.ts";
import { changesText } from "../../filled-template/changes-text.ts";
import { fastChecksText } from "../../filled-template/fast-checks-text.ts";
import { filledTemplate } from "../../filled-template/filled-template.ts";
import { findingsText } from "../../filled-template/findings-text.ts";

/** The folder of this agent's prompt templates. */
const PROMPTS = new URL("../prompts/", import.meta.url);

/**
 * The polisher's prompt: its template, `prompts/polisher.md`, with the
 * story, the findings routed to it, the story's changes and the fast checks
 * filled in. In the feature review, the template is
 * `prompts/feature-review-polisher.md`, with the feature and its changes,
 * which asks for a subject for the commit of its fixes.
 */
export async function polisherPrompt(input: PolisherInput): Promise<string> {
  const shared = {
    findings: findingsText(input.findings),
    fastChecks: fastChecksText(input.fastChecks),
  };
  // The polisher works within the story's whole changes, in a re-review
  // too, or the feature's.
  if ("story" in input) {
    return filledTemplate(PROMPTS, "polisher", {
      ...shared,
      storyTitle: input.story.title,
      storyText: input.story.text,
      changes: changesText(input.changes, { whose: "story", since: "base" }),
    });
  }
  return filledTemplate(PROMPTS, "feature-review-polisher", {
    ...shared,
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
    changes: changesText(input.changes, { whose: "feature", since: "base" }),
  });
}
