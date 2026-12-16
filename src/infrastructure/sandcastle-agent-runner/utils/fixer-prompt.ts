import type { FixerInput } from "../../../application/contracts/agent-runner/types/fixer-input.ts";
import { checksText } from "./checks-text.ts";
import { failingChecksText } from "./failing-checks-text.ts";
import { filledTemplate } from "./filled-template.ts";

/**
 * The prompt of a fix loop's first fixer call: its template,
 * `prompts/fixer.md`, with the story, the full checks and the failing
 * checks filled in.
 */
export async function fixerPrompt(input: FixerInput): Promise<string> {
  return filledTemplate("fixer", {
    storyTitle: input.story.title,
    storyText: input.story.text,
    fullChecks: checksText(input.fullChecks),
    failingChecks: failingChecksText(input.failing),
  });
}
