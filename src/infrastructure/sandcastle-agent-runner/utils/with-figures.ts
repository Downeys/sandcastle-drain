import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { AgentCall } from "../../../domain/agents/agent-call/agent-call.ts";
import type { CallEnd } from "../types/call-end.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import type { RanCall } from "../types/ran-call.ts";
import { thisCallSpend } from "./this-call-spend.ts";

/**
 * An agent call that ran, with what it came to read by `read`, and what it
 * took (ADR 0008).
 */
export function withFigures<R>(
  open: OpenSandbox,
  call: RanCall,
  read: (end: CallEnd) => AgentCallOutcome<R>,
): AgentCall<R> {
  const { result } = call;
  const session = result?.sessionId;
  const spend =
    result === undefined
      ? undefined
      : thisCallSpend(
          result,
          session === undefined ? undefined : open.sessionUsage.get(session),
        );
  // A limit hit's event gives an empty map, which isn't the session's total.
  if (
    session !== undefined &&
    result?.modelUsage !== undefined &&
    Object.keys(result.modelUsage).length > 0
  ) {
    open.sessionUsage.set(session, result.modelUsage);
  }
  return {
    outcome: read(call.end),
    startedAt: call.startedAt,
    durationMs: call.durationMs,
    ...spend,
    ...(result?.turns === undefined ? {} : { turns: result.turns }),
    ...(result?.terminalReason === undefined
      ? {}
      : { terminalReason: result.terminalReason }),
    compactions: call.compactions,
    transcript: call.transcript,
    ...(call.leftovers === undefined ? {} : { leftovers: call.leftovers }),
    ...(call.session === undefined ? {} : { session: call.session }),
  };
}
