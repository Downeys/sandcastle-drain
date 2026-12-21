import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import { resultRetryPrompt } from "../filled-template/result-retry-prompt.ts";
import type { StructuredPrompt } from "../types/structured-prompt.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./constants/implementer-result-schema.ts";
import { IMPLEMENTER_TAG } from "./constants/implementer-tag.ts";

/**
 * A result retry of the implementer's (ADR 0004), in the session it
 * resumes. drain passes `--resume` itself, and Claude finds the session in
 * the story's Claude folder. sandcastle's own `resumeSession` would first
 * look for the session's file on the host, where an isolated provider never
 * puts it.
 */
export function implementerRetry(
  retry: ResultRetry,
): StructuredPrompt<ImplementerResult> {
  return {
    step: "implementer",
    prompt: resultRetryPrompt(IMPLEMENTER_TAG, retry),
    tag: IMPLEMENTER_TAG,
    schema: IMPLEMENTER_RESULT_SCHEMA,
    extraArgs: ["--resume", retry.session],
  };
}
