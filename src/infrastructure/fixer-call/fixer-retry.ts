import type { LimitRetry } from "../../application/contracts/agent-runner/types/limit-retry.ts";
import { limitRetry } from "../limit-retry/limit-retry.ts";
import type { PlainCall } from "../types/plain-call.ts";

/** A limit retry of a fixer's call (ADR 0004), in the session it resumes. */
export function fixerRetry(retry: LimitRetry): PlainCall {
  return limitRetry({ step: "fixer" }, retry);
}
