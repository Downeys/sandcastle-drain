import type { AgentCall } from "../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../domain/agents/agent-call-outcome/agent-call-outcome.ts";

/**
 * The ledger story's fixer's agent call, its sandbox's `n`th run, which came
 * to this outcome, in this session if it reported one.
 */
export function fixerCall(
  n: number,
  outcome: AgentCallOutcome<null>,
  session?: string,
): AgentCall<null> {
  return {
    outcome,
    startedAt: `2026-12-14T10:4${n}:00.000Z`,
    durationMs: n * 1_000,
    tokens: { input: n, output: n * 10, cacheRead: n * 100, cacheWrite: 0 },
    costUsd: n / 4,
    turns: n * 2,
    terminalReason: "completed",
    compactions: 0,
    transcript: `ledger/${n}-fixer.transcript.jsonl`,
    ...(session === undefined ? {} : { session }),
  };
}
