import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { LensResult } from "../../domain/agents/lens-result/lens-result.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";

/** A lens's agent call that returned these findings. */
export function found(...findings: Finding[]): AgentCallOutcome<LensResult> {
  return { kind: "returned", result: { findings, previous: [] }, commits: 0 };
}
