import type * as z from "zod";
import type { LensInput } from "../../application/contracts/agent-runner/types/lens-input.ts";
import type { Lens } from "../../domain/agents/lens/lens.ts";
import type { StructuredPrompt } from "../types/structured-prompt.ts";
import { LENS_DISALLOWED_TOOLS } from "./constants/lens-disallowed-tools.ts";
import type { LENS_RESULT_SCHEMA } from "./constants/lens-result-schema.ts";
import { LENS_TAG } from "./constants/lens-tag.ts";
import { lensPrompt } from "./utils/lens-prompt.ts";
import { lensResultSchemaFor } from "./utils/lens-result-schema-for.ts";

/**
 * A lens's agent call (ADR 0005), without Claude Code's editing tools: what
 * it's told, and how its result is read. Its `previous` must answer each of
 * its earlier findings once. `lensResultFrom` makes the result drain's.
 */
export async function lensCall(
  lens: Lens,
  input: LensInput,
): Promise<StructuredPrompt<z.output<typeof LENS_RESULT_SCHEMA>>> {
  return {
    step: lens,
    prompt: await lensPrompt(lens, input),
    tag: LENS_TAG,
    schema: lensResultSchemaFor(input.earlier),
    extraArgs: LENS_DISALLOWED_TOOLS,
  };
}
