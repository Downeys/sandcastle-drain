import type { FixerResume } from "../../application/contracts/agent-runner/types/fixer-resume.ts";
import type { PlainCall } from "../types/plain-call.ts";
import { resumeArgs } from "../utils/resume-args.ts";
import { fixerResumedPrompt } from "./utils/fixer-resumed-prompt.ts";

/**
 * A fixer's call that resumes the session of the fix loop's previous fixer
 * call, as a result retry resumes the implementer's.
 */
export async function resumedFixerCall(
  resume: FixerResume,
): Promise<PlainCall> {
  return {
    step: "fixer",
    prompt: await fixerResumedPrompt(resume),
    extraArgs: resumeArgs(resume.session),
  };
}
