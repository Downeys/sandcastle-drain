import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../domain/agents/implementer-result/implementer-result.ts";

/**
 * The implementer's `n`th agent call in its story's sandbox, which came to
 * this outcome, with figures that grow with `n`.
 */
export function agentCall(
  storyId: string,
  n: number,
  outcome: AgentCallOutcome<ImplementerResult>,
): AgentCall<ImplementerResult> {
  return {
    outcome,
    startedAt: `2026-12-14T10:3${n}:00.000Z`,
    durationMs: n * 1_000,
    tokens: {
      input: n,
      output: n * 10,
      cacheRead: n * 100,
      cacheWrite: n * 1_000,
    },
    costUsd: n / 4,
    turns: n * 2,
    terminalReason: "completed",
    compactions: n - 1,
    transcript: `${storyId}/${n}-implementer.transcript.jsonl`,
  };
}
