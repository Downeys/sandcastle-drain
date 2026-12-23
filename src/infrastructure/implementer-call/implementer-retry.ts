import type { LimitRetry } from "../../application/contracts/agent-runner/types/limit-retry.ts";
import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import { limitRetry } from "../limit-retry/limit-retry.ts";
import { resultRetry } from "../result-retry/result-retry.ts";
import type { StructuredCall } from "../types/structured-call.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./constants/implementer-result-schema.ts";
import { IMPLEMENTER_TAG } from "./constants/implementer-tag.ts";

/**
 * A result retry or a limit retry of the implementer's (ADR 0004), in the
 * session it resumes.
 */
export function implementerRetry(
  retry: ResultRetry | LimitRetry,
): StructuredCall<ImplementerResult> {
  const call = {
    step: "implementer",
    tag: IMPLEMENTER_TAG,
    schema: IMPLEMENTER_RESULT_SCHEMA,
  } as const;
  return retry.kind === "result-retry"
    ? resultRetry(call, retry)
    : limitRetry(call, retry);
}
