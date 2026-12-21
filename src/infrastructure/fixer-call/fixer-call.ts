import type { FixerInput } from "../../application/contracts/agent-runner/types/fixer-input.ts";
import type { PlainCall } from "../types/plain-call.ts";
import { fixerPrompt } from "./utils/fixer-prompt.ts";

/** The fix loop's first fixer call (ADR 0004): what it's told. */
export async function fixerCall(input: FixerInput): Promise<PlainCall> {
  return { step: "fixer", prompt: await fixerPrompt(input) };
}
