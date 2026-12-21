import type * as z from "zod";
import type { LensInput } from "../../application/contracts/agent-runner/types/lens-input.ts";
import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { Lens } from "../../domain/agents/lens/lens.ts";
import { resultRetryPrompt } from "../filled-template/result-retry-prompt.ts";
import type { StructuredPrompt } from "../types/structured-prompt.ts";
import { LENS_DISALLOWED_TOOLS } from "./constants/lens-disallowed-tools.ts";
import type { LENS_RESULT_SCHEMA } from "./constants/lens-result-schema.ts";
import { LENS_TAG } from "./constants/lens-tag.ts";
import { lensResultSchemaFor } from "./utils/lens-result-schema-for.ts";

/**
 * A result retry of a lens's, as the implementer's is, still without the
 * editing tools.
 */
export function lensRetry(
  lens: Lens,
  input: LensInput,
  retry: ResultRetry,
): StructuredPrompt<z.output<typeof LENS_RESULT_SCHEMA>> {
  return {
    step: lens,
    prompt: resultRetryPrompt(LENS_TAG, retry),
    tag: LENS_TAG,
    schema: lensResultSchemaFor(input.earlier),
    extraArgs: ["--resume", retry.session, ...LENS_DISALLOWED_TOOLS],
  };
}
