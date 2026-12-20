import type { PolisherInput } from "../../../application/contracts/agent-runner/types/polisher-input.ts";
import { changesText } from "./changes-text.ts";
import { fastChecksText } from "./fast-checks-text.ts";
import { filledTemplate } from "./filled-template.ts";
import { findingsText } from "./findings-text.ts";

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
    return filledTemplate("polisher", {
      ...shared,
      storyTitle: input.story.title,
      storyText: input.story.text,
      changes: changesText(input.changes, { whose: "story", since: "base" }),
    });
  }
  return filledTemplate("feature-review-polisher", {
    ...shared,
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
    changes: changesText(input.changes, { whose: "feature", since: "base" }),
  });
}
