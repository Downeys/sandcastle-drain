import type { LimitRetry } from "../../application/contracts/agent-runner/types/limit-retry.ts";
import type { PlainCall } from "../types/plain-call.ts";
import { resumeArgs } from "../utils/resume-args.ts";
import { limitRetryPrompt } from "./utils/limit-retry-prompt.ts";

/**
 * A limit retry (GLOSSARY.md, ADR 0004) of a step's call, in the session the
 * subscription limit stopped, once the limit has reset: the same flags, and
 * for a structured call the same tag and schema, with drain's own text.
 */
export function limitRetry<C extends Omit<PlainCall, "prompt">>(
  call: C,
  retry: LimitRetry,
): C & Pick<Required<PlainCall>, "prompt" | "extraArgs"> {
  const { step } = call;
  const prompt = limitRetryPrompt({
    ...("tag" in call && typeof call.tag === "string" ? { tag: call.tag } : {}),
    commitsKept:
      step === "implementer" || step === "fixer" || step === "polisher",
  });
  return {
    ...call,
    prompt,
    extraArgs: [...resumeArgs(retry.session), ...(call.extraArgs ?? [])],
  };
}
