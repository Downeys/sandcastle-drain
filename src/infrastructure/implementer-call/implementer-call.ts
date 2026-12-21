import type { ImplementerInput } from "../../application/contracts/agent-runner/types/implementer-input.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";
import type { StructuredPrompt } from "../types/structured-prompt.ts";
import { IMPLEMENTER_RESULT_SCHEMA } from "./constants/implementer-result-schema.ts";
import { IMPLEMENTER_TAG } from "./constants/implementer-tag.ts";
import { implementerPrompt } from "./utils/implementer-prompt.ts";

/**
 * The implementer's agent call (ADR 0004): what it's told, and how its
 * result is read. An inline prompt reaches the agent as it is. A prompt file
 * would have sandcastle fill {{KEY}}s and run !`commands` in the story's
 * text.
 */
export async function implementerCall(
  input: ImplementerInput,
): Promise<StructuredPrompt<ImplementerResult>> {
  return {
    step: "implementer",
    prompt: await implementerPrompt(input),
    tag: IMPLEMENTER_TAG,
    schema: IMPLEMENTER_RESULT_SCHEMA,
  };
}
