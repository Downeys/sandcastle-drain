// Claude Code's stream-json events, as the stub `claude` prints them. Every
// key of an event is one that Claude Code prints too (fixtures/recorded-events.json).
import { randomUUID } from "node:crypto";
import type { CallContext } from "../types/call-context.ts";
import type { CompactMetadata } from "../types/compact-metadata.ts";
import type { RateLimitInfo } from "../types/rate-limit-info.ts";
import type { ScriptedReset } from "../types/scripted-reset.ts";
import type { ScriptedCall } from "../types/scripted-call.ts";
import type { StreamEvent } from "../types/stream-event.ts";
import type { StreamStep } from "../types/stream-step.ts";

/** The events the stub prints for a scripted call, in order. */
export function streamEvents(
  call: ScriptedCall,
  context: CallContext,
): StreamEvent[] {
  if (call.failsToStart === true) return [];
  const steps = call.stream ?? [{ text: call.result?.result ?? "" }];
  const lastText = steps.findLast((step) => "text" in step);
  const text = lastText === undefined ? "" : lastText.text;
  return [
    init(context),
    ...steps.map((step) => streamStep(step, context)),
    ...(call.cutOff === true ? [] : [result(call, text, context)]),
  ];
}

function streamStep(step: StreamStep, context: CallContext): StreamEvent {
  if ("text" in step) return assistantText(step.text, context);
  if ("compaction" in step) return compactBoundary(step.compaction, context);
  if ("rateLimit" in step) return rateLimitEvent(step.rateLimit, context);
  return rateLimitError(step.rateLimitError, context);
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

function assistantText(
  text: string,
  context: CallContext,
  model = context.model,
): StreamEvent {
  return {
    type: "assistant",
    message: {
      model,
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

// In place of a reply, Claude Code writes the limit's text as an assistant
// message from a synthetic model (ADR 0004).
function rateLimitError(text: string, context: CallContext): StreamEvent {
  return {
    ...assistantText(text, context, "<synthetic>"),
    error: "rate_limit",
  };
}

function compactBoundary(
  metadata: CompactMetadata,
  context: CallContext,
): StreamEvent {
  return {
    type: "system",
    subtype: "compact_boundary",
    uuid: randomUUID(),
    compact_metadata: {
      trigger: "auto",
      pre_tokens: 160_000,
      post_tokens: 30_000,
      duration_ms: 8_000,
      ...metadata,
    },
    session_id: context.sessionId,
  };
}

function rateLimitEvent(
  info: RateLimitInfo,
  context: CallContext,
): StreamEvent {
  const now = Math.floor(Date.now() / 1000);
  const fiveHours = now + 5 * 60 * 60;
  const sevenDays = now + 7 * 24 * 60 * 60;
  const at = (reset: ScriptedReset): number =>
    typeof reset === "number" ? reset : now + reset.secondsFromNow;
  const { resetsAt, unifiedWindows, ...rest } = info;
  return {
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      resetsAt: fiveHours,
      rateLimitType: "five_hour",
      unifiedWindows: {
        five_hour: { utilization: 0.5, resetsAt: fiveHours, status: "allowed" },
        seven_day: { utilization: 0.2, resetsAt: sevenDays, status: "allowed" },
      },
      ...rest,
      ...(resetsAt === undefined ? {} : { resetsAt: at(resetsAt) }),
      ...(unifiedWindows === undefined
        ? {}
        : {
            unifiedWindows: Object.fromEntries(
              Object.entries(unifiedWindows).map(([name, window]) => [
                name,
                { ...window, resetsAt: at(window.resetsAt) },
              ]),
            ),
          }),
    },
    uuid: randomUUID(),
    session_id: context.sessionId,
  };
}

function result(
  call: ScriptedCall,
  text: string,
  context: CallContext,
): StreamEvent {
  const usage = { [context.model]: modelUsage() };
  const event: Record<string, unknown> = {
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
  for (const field of call.resultWithout ?? []) delete event[field];
  return event;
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
