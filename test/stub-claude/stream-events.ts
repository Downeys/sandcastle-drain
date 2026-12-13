// Claude Code's stream-json events, as the stub `claude` prints them. Every
// key of an event is one that Claude Code prints too (recorded-events.json).
import { randomUUID } from "node:crypto";
import type { ScriptedCall } from "./script.ts";

/** One line of Claude Code's `--output-format stream-json`. */
export type StreamEvent = Readonly<Record<string, unknown>>;

/** What the stub knows about the agent call it is answering. */
export type CallContext = {
  readonly sessionId: string;
  /** The `--model` the call was given. */
  readonly model: string;
  /** The call's working folder. */
  readonly cwd: string;
};

/** The events the stub prints for a scripted call, in order. */
export function streamEvents(
  call: ScriptedCall,
  context: CallContext,
): StreamEvent[] {
  const text = call.result?.result ?? "";
  return [
    init(context),
    assistantText(text, context),
    result(call, text, context),
  ];
}

function init(context: CallContext): StreamEvent {
  return {
    type: "system",
    subtype: "init",
    cwd: context.cwd,
    session_id: context.sessionId,
    model: context.model,
    permissionMode: "bypassPermissions",
    uuid: randomUUID(),
  };
}

function assistantText(text: string, context: CallContext): StreamEvent {
  return {
    type: "assistant",
    message: {
      model: context.model,
      id: `msg_${randomUUID()}`,
      type: "message",
      role: "assistant",
      content: [{ type: "text", text }],
      stop_reason: null,
      usage: {
        input_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        output_tokens: 0,
      },
    },
    parent_tool_use_id: null,
    session_id: context.sessionId,
    uuid: randomUUID(),
  };
}

function result(
  call: ScriptedCall,
  text: string,
  context: CallContext,
): StreamEvent {
  const usage = { [context.model]: modelUsage() };
  return {
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 1,
    terminal_reason: "completed",
    result: text,
    session_id: context.sessionId,
    total_cost_usd: 0,
    duration_ms: 0,
    modelUsage: usage,
    model_usage_since_last_result: usage,
    uuid: randomUUID(),
    ...call.result,
  };
}

function modelUsage(): StreamEvent {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadInputTokens: 0,
    cacheCreationInputTokens: 0,
    webSearchRequests: 0,
    costUSD: 0,
    contextWindow: 200_000,
    maxOutputTokens: 32_000,
  };
}
