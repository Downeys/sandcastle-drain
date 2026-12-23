import type { LimitRetry } from "../../application/contracts/agent-runner/types/limit-retry.ts";
import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import { limitRetry } from "../limit-retry/limit-retry.ts";
import { resultRetry } from "../result-retry/result-retry.ts";
import type { StructuredCall } from "../types/structured-call.ts";
import { POLISHER_TAG } from "./constants/polisher-tag.ts";
import { polisherResultSchemaFor } from "./utils/polisher-result-schema-for.ts";

/**
 * A result retry or a limit retry of the polisher's, as the implementer's
 * are, whose result must still answer each of these findings.
 */
export function polisherRetry(
  findings: readonly Finding[],
  retry: ResultRetry | LimitRetry,
): StructuredCall<PolisherResult> {
  const call = {
    step: "polisher",
    tag: POLISHER_TAG,
    schema: polisherResultSchemaFor(findings),
  } as const;
  return retry.kind === "result-retry"
    ? resultRetry(call, retry)
    : limitRetry(call, retry);
}
