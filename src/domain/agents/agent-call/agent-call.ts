import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { Tokens } from "../../accounting/tokens/tokens.ts";

/**
 * One agent call (GLOSSARY.md): what it came to, with its structured result
 * `R`, and what it took (ADR 0008). A figure is missing when the call didn't
 * report it, such as the tokens of a call cut off before its `result` event.
 */
export type AgentCall<R> = {
  readonly outcome: AgentCallOutcome<R>;
  /** When the call started, in ISO 8601 UTC. */
  readonly startedAt: string;
  readonly durationMs: number;
  /** The call's own tokens, summed across its models, compaction included. */
  readonly tokens?: Tokens;
  /** The call's own cost at list prices, in US dollars. */
  readonly costUsd?: number;
  readonly turns?: number;
  /** Why Claude Code ended the call, such as `completed` or `max_turns`. */
  readonly terminalReason?: string;
  /** How many times Claude Code compacted the call's context. */
  readonly compactions: number;
  /**
   * The call's transcript (GLOSSARY.md), its raw stream, as a POSIX path
   * from the drain's folder, such as `ledger/1-implementer.transcript.jsonl`.
   */
  readonly transcript: string;
  /**
   * The patch of what the call left behind, as a POSIX path from the drain's
   * folder, such as `ledger/1-implementer.uncommitted.patch`. Missing when it
   * left nothing.
   */
  readonly leftovers?: string;
  /**
   * The call's session (GLOSSARY.md), which a later agent call can resume.
   * Missing when the call's stream reported none.
   */
  readonly session?: string;
};
