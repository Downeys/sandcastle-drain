import type { FixerResume } from "../../../application/contracts/agent-runner/types/fixer-resume.ts";
import { failingChecksText } from "./failing-checks-text.ts";
import { filledTemplate } from "./filled-template.ts";

/**
 * The prompt of a fixer call that resumes the previous one's session: its
 * template, `prompts/fixer-resumed.md`, with the failing checks filled in.
 */
export async function fixerResumedPrompt(resume: FixerResume): Promise<string> {
  return filledTemplate("fixer-resumed", {
    failingChecks: failingChecksText(resume.failing),
  });
}
