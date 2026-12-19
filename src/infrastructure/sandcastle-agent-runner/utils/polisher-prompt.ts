import type { PolisherInput } from "../../../application/contracts/agent-runner/types/polisher-input.ts";
import { changesText } from "./changes-text.ts";
import { fastChecksText } from "./fast-checks-text.ts";
import { filledTemplate } from "./filled-template.ts";
import { findingsText } from "./findings-text.ts";

/**
 * The polisher's prompt: its template, `prompts/polisher.md`, with the
 * story, the findings routed to it, the story's changes and the fast checks
 * filled in.
 */
export async function polisherPrompt(input: PolisherInput): Promise<string> {
  return filledTemplate("polisher", {
    storyTitle: input.story.title,
    storyText: input.story.text,
    findings: findingsText(input.findings),
    // The polisher works within the story's whole changes, in a re-review
    // too.
    changes: changesText(input.changes, { whose: "story", since: "base" }),
    fastChecks: fastChecksText(input.fastChecks),
  });
}
