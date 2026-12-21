import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import { resultRetryPrompt } from "../filled-template/result-retry-prompt.ts";
import type { StructuredCall } from "../types/structured-call.ts";
import { resumeArgs } from "../utils/resume-args.ts";

/**
 * A result retry (GLOSSARY.md, ADR 0004) of a step's structured call, in the
 * session it resumes: the same tag, schema and flags, with sandcastle's text
 * for what was wrong with the result before it.
 */
export function resultRetry<R>(
  call: Omit<StructuredCall<R>, "prompt">,
  retry: ResultRetry,
): StructuredCall<R> {
  return {
    ...call,
    prompt: resultRetryPrompt(call.tag, retry),
    extraArgs: [...resumeArgs(retry.session), ...(call.extraArgs ?? [])],
  };
}
