import type { PolisherInput } from "../../application/contracts/agent-runner/types/polisher-input.ts";
import type { PolisherResult } from "../../domain/agents/polisher-result/polisher-result.ts";
import type { StructuredPrompt } from "../types/structured-prompt.ts";
import { POLISHER_TAG } from "./constants/polisher-tag.ts";
import { polisherPrompt } from "./utils/polisher-prompt.ts";
import { polisherResultSchemaFor } from "./utils/polisher-result-schema-for.ts";

/**
 * The polisher's agent call (ADR 0005), in a fresh session in the story's
 * clone, as the implementer's and the fixer's are. Its result's schema is
 * built for the findings, so a result that misses one fails it.
 */
export async function polisherCall(
  input: PolisherInput,
): Promise<StructuredPrompt<PolisherResult>> {
  return {
    step: "polisher",
    prompt: await polisherPrompt(input),
    tag: POLISHER_TAG,
    schema: polisherResultSchemaFor(input.findings),
  };
}
