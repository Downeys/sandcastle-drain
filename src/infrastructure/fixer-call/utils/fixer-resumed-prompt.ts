import type { FixerResume } from "../../../application/contracts/agent-runner/types/fixer-resume.ts";
import { failingChecksText } from "./failing-checks-text.ts";
import { filledTemplate } from "../../filled-template/filled-template.ts";

/** The folder of this agent's prompt templates. */
const PROMPTS = new URL("../prompts/", import.meta.url);

/**
 * The prompt of a fixer call that resumes the previous one's session: its
 * template, `prompts/fixer-resumed.md`, with the failing checks filled in.
 */
export async function fixerResumedPrompt(resume: FixerResume): Promise<string> {
  return filledTemplate(PROMPTS, "fixer-resumed", {
    failingChecks: failingChecksText(resume.failing),
  });
}
