import type { AgentProvider } from "@ai-hero/sandcastle";
import * as z from "zod";
import type { LimitReport } from "../../../domain/agents/subscription-limit/types/limit-report.ts";
import type { UsageByModel } from "../types/usage-by-model.ts";
import type { ResultEvent } from "../types/result-event.ts";

/** One model's entry in a `result` event's usage maps, in Claude Code's names. */
const MODEL_USAGE_ENTRY = z.looseObject({
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadInputTokens: z.number(),
  cacheCreationInputTokens: z.number(),
  costUSD: z.number(),
});

/** A usage map, by model's name, normalized to drain's names. */
const USAGE_MAP = z
  .record(z.string(), MODEL_USAGE_ENTRY)
  .transform((map): UsageByModel =>
    Object.fromEntries(
      Object.entries(map).map(([model, usage]) => [
        model,
        {
          input: usage.inputTokens,
          output: usage.outputTokens,
          cacheRead: usage.cacheReadInputTokens,
          cacheWrite: usage.cacheCreationInputTokens,
          costUsd: usage.costUSD,
        },
      ]),
    ),
  );

/**
 * The fields drain reads from Claude Code's `result` event, and no others. A
 * figure of the wrong shape is dropped, rather than the event, so an early
 * end is still told from a failure.
 */
const RESULT_LINE = z.looseObject({
  type: z.literal("result"),
  terminal_reason: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
  session_id: z.string().optional().catch(undefined),
  num_turns: z.number().optional().catch(undefined),
  modelUsage: USAGE_MAP.optional().catch(undefined),
  model_usage_since_last_result: USAGE_MAP.optional().catch(undefined),
});

/** A `compact_boundary` event, which Claude Code prints for each compaction. */
const COMPACT_BOUNDARY_LINE = z.looseObject({
  type: z.literal("system"),
  subtype: z.literal("compact_boundary"),
});

/** A `system`/`init` event, which opens every stream with the call's session. */
const INIT_LINE = z.looseObject({
  type: z.literal("system"),
  subtype: z.literal("init"),
  session_id: z.string().min(1),
});

/**
 * What Claude Code prints in place of a reply at the subscription limit: an
 * assistant event with `"error": "rate_limit"`, of the agent's own turn,
 * not a subagent's (ADR 0004).
 */
const LIMIT_ERROR_LINE = z.looseObject({
  type: z.literal("assistant"),
  parent_tool_use_id: z.null(),
  error: z.literal("rate_limit"),
});

/** One window of a `rate_limit_event`. A field of the wrong shape is dropped. */
const LIMIT_WINDOW = z.looseObject({
  status: z.string().optional().catch(undefined),
  resetsAt: z.number().optional().catch(undefined),
});

/**
 * The fields drain reads from a `rate_limit_event`, and no others. A field of
 * the wrong shape is dropped, rather than the event.
 */
const RATE_LIMIT_LINE = z.looseObject({
  type: z.literal("rate_limit_event"),
  rate_limit_info: z.looseObject({
    status: z.string().optional().catch(undefined),
    rateLimitType: z.string().optional().catch(undefined),
    resetsAt: z.number().optional().catch(undefined),
    unifiedWindows: z
      .record(z.string(), LIMIT_WINDOW)
      .optional()
      .catch(undefined),
  }),
});

/**
 * An agent whose agent call's stream the runner can read (ADR 0004, ADR
 * 0008). sandcastle reads the `result` event but keeps only its text, and
 * only its file logging hands the stream on. So this wraps the agent's
 * `parseStreamLine`, which sandcastle calls on every line of stdout: each
 * line still goes to the agent's own parser, as it is, and is kept, the last
 * `result` event and `rate_limit_event` with it, each `compact_boundary`
 * event is counted, and a limit hit is noted. Wrap it innermost, since the
 * other wrappers keep the parser they're given.
 */
export function watchingStream(agent: AgentProvider): {
  readonly agent: AgentProvider;
  /** What the stream has shown so far. */
  readonly watched: () => {
    /** The last `result` event, if there's been one. */
    readonly result?: ResultEvent;
    /**
     * The call's session (GLOSSARY.md), as its `system`/`init` event gives
     * it, or failing that its last `result` event, if the stream has shown it.
     */
    readonly session?: string;
    /** How many times Claude Code compacted the call's context. */
    readonly compactions: number;
    /**
     * Whether the agent's own turn ended at the subscription limit, with
     * Claude Code's `rate_limit` error.
     */
    readonly limitHit: boolean;
    /** The last `rate_limit_event`, if there's been one. */
    readonly limitReport?: LimitReport;
    /** Every line of the stream, in order, as it was given. */
    readonly lines: readonly string[];
  };
} {
  let last: ResultEvent | undefined;
  let init: string | undefined;
  let compactions = 0;
  let limitHit = false;
  let report: LimitReport | undefined;
  const lines: string[] = [];
  return {
    agent: {
      ...agent,
      parseStreamLine: (line) => {
        lines.push(line);
        last = resultEvent(line) ?? last;
        init ??= initSession(line);
        if (isCompaction(line)) compactions += 1;
        limitHit ||= isLimitError(line);
        report = limitReport(line) ?? report;
        return agent.parseStreamLine(line);
      },
    },
    watched: () => {
      const session = init ?? last?.sessionId;
      return {
        ...(last === undefined ? {} : { result: last }),
        ...(session === undefined ? {} : { session }),
        compactions,
        limitHit,
        ...(report === undefined ? {} : { limitReport: report }),
        lines: [...lines],
      };
    },
  };
}

/** A line's `result` event, if it is one. */
function resultEvent(line: string): ResultEvent | undefined {
  // Most lines aren't, and some are long, so it parses only likely ones.
  if (!line.includes('"type":"result"')) return undefined;
  const parsed = RESULT_LINE.safeParse(json(line));
  if (!parsed.success) return undefined;
  const {
    terminal_reason,
    is_error,
    result,
    session_id,
    num_turns,
    modelUsage,
    model_usage_since_last_result,
  } = parsed.data;
  return {
    ...(terminal_reason === undefined
      ? {}
      : { terminalReason: terminal_reason }),
    isError: is_error ?? false,
    ...(result === undefined ? {} : { text: result }),
    ...(session_id === undefined ? {} : { sessionId: session_id }),
    ...(num_turns === undefined ? {} : { turns: num_turns }),
    ...(modelUsage === undefined ? {} : { modelUsage }),
    ...(model_usage_since_last_result === undefined
      ? {}
      : { sinceLastResult: model_usage_since_last_result }),
  };
}

/** The session of a line's `system`/`init` event, if it is one. */
function initSession(line: string): string | undefined {
  if (!line.includes('"init"')) return undefined;
  const parsed = INIT_LINE.safeParse(json(line));
  return parsed.success ? parsed.data.session_id : undefined;
}

/** Whether a line is a `compact_boundary` event. */
function isCompaction(line: string): boolean {
  return (
    line.includes('"compact_boundary"') &&
    COMPACT_BOUNDARY_LINE.safeParse(json(line)).success
  );
}

/** Whether a line is the agent's own `rate_limit` error. */
function isLimitError(line: string): boolean {
  return (
    line.includes('"rate_limit"') &&
    LIMIT_ERROR_LINE.safeParse(json(line)).success
  );
}

/** A line's `rate_limit_event`, in drain's names, if it is one. */
function limitReport(line: string): LimitReport | undefined {
  if (!line.includes('"rate_limit_event"')) return undefined;
  const parsed = RATE_LIMIT_LINE.safeParse(json(line));
  if (!parsed.success) return undefined;
  const { status, rateLimitType, resetsAt, unifiedWindows } =
    parsed.data.rate_limit_info;
  return {
    ...(status === undefined ? {} : { status }),
    ...(rateLimitType === undefined ? {} : { window: rateLimitType }),
    ...(resetsAt === undefined ? {} : { resetsAt }),
    windows: Object.entries(unifiedWindows ?? {}).map(([name, window]) => ({
      name,
      ...(window.status === undefined ? {} : { status: window.status }),
      ...(window.resetsAt === undefined ? {} : { resetsAt: window.resetsAt }),
    })),
  };
}

/** A line's JSON, or undefined if it holds none. */
function json(line: string): unknown {
  if (!line.startsWith("{")) return undefined;
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
