import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import { resultRetry } from "../result-retry/result-retry.ts";
import type { StructuredCall } from "../types/structured-call.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./constants/implementer-result-schema.ts";
import { IMPLEMENTER_TAG } from "./constants/implementer-tag.ts";

/** A result retry of the implementer's (ADR 0004), in the session it resumes. */
export function implementerRetry(
  retry: ResultRetry,
): StructuredCall<ImplementerResult> {
  return resultRetry(
    {
      step: "implementer",
      tag: IMPLEMENTER_TAG,
      schema: IMPLEMENTER_RESULT_SCHEMA,
    },
    retry,
  );
}
