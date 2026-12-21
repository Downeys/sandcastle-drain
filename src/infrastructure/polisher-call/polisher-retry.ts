import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import { resultRetryPrompt } from "../filled-template/result-retry-prompt.ts";
import type { StructuredPrompt } from "../types/structured-prompt.ts";
import { POLISHER_TAG } from "./constants/polisher-tag.ts";
import { polisherResultSchemaFor } from "./utils/polisher-result-schema-for.ts";

/**
 * A result retry of the polisher's, as the implementer's is, whose result
 * must still answer each of these findings.
 */
export function polisherRetry(
  findings: readonly Finding[],
  retry: ResultRetry,
): StructuredPrompt<PolisherResult> {
  return {
    step: "polisher",
    prompt: resultRetryPrompt(POLISHER_TAG, retry),
    tag: POLISHER_TAG,
    schema: polisherResultSchemaFor(findings),
    extraArgs: ["--resume", retry.session],
  };
}
