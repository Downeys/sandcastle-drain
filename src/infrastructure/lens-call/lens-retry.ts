import type * as z from "zod";
import type { LensInput } from "../../application/contracts/agent-runner/types/lens-input.ts";
import type { LimitRetry } from "../../application/contracts/agent-runner/types/limit-retry.ts";
import type { ResultRetry } from "../../application/contracts/agent-runner/types/result-retry.ts";
import type { Lens } from "../../domain/agents/lens/lens.ts";
import { limitRetry } from "../limit-retry/limit-retry.ts";
import { resultRetry } from "../result-retry/result-retry.ts";
import type { StructuredCall } from "../types/structured-call.ts";
import { LENS_DISALLOWED_TOOLS } from "./constants/lens-disallowed-tools.ts";
import type { LENS_RESULT_SCHEMA } from "./constants/lens-result-schema.ts";
import { LENS_TAG } from "./constants/lens-tag.ts";
import { lensResultSchemaFor } from "./utils/lens-result-schema-for.ts";

/**
 * A result retry or a limit retry of a lens's, as the implementer's are,
 * still without the editing tools.
 */
export function lensRetry(
  lens: Lens,
  input: LensInput,
  retry: ResultRetry | LimitRetry,
): StructuredCall<z.output<typeof LENS_RESULT_SCHEMA>> {
  const call = {
    step: lens,
    tag: LENS_TAG,
    schema: lensResultSchemaFor(input.earlier),
    extraArgs: LENS_DISALLOWED_TOOLS,
  };
  return retry.kind === "result-retry"
    ? resultRetry(call, retry)
    : limitRetry(call, retry);
}
