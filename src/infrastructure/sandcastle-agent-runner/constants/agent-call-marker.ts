/**
 * The first line of every agent call's command (ADR 0003). Only drain's
 * wrapper writes it, and drain's Docker provider passes the Claude token only
 * to a command that starts with it.
 */
export const AGENT_CALL_MARKER = ": drain-agent-call";
