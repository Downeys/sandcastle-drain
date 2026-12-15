import type { AgentProvider } from "@ai-hero/sandcastle";
import * as z from "zod";
import type { ResultEvent } from "../types/result-event.ts";

/** The fields drain reads from Claude Code's `result` event, and no others. */
const RESULT_LINE = z.looseObject({
  type: z.literal("result"),
  terminal_reason: z.string().optional(),
  is_error: z.boolean().optional(),
  result: z.string().optional(),
});

/** A `compact_boundary` event, which Claude Code prints for each compaction. */
const COMPACT_BOUNDARY_LINE = z.looseObject({
  type: z.literal("system"),
  subtype: z.literal("compact_boundary"),
});

/**
 * An agent whose agent call's stream the runner can read (ADR 0004, ADR
 * 0008). sandcastle reads the `result` event but keeps only its text, and
 * only its file logging hands the stream on. So this wraps the agent's
 * `parseStreamLine`, which sandcastle calls on every line of stdout: each
 * line still goes to the agent's own parser, as it is, and is kept, the last
 * `result` event with it, and each `compact_boundary` event is counted. Wrap
 * it innermost, since the other wrappers keep the parser they're given.
 */
export function watchingStream(agent: AgentProvider): {
  readonly agent: AgentProvider;
  /** What the stream has shown so far. */
  readonly watched: () => {
    /** The last `result` event, if there's been one. */
    readonly result?: ResultEvent;
    /** How many times Claude Code compacted the call's context. */
    readonly compactions: number;
    /** Every line of the stream, in order, as it was given. */
    readonly lines: readonly string[];
  };
} {
  let last: ResultEvent | undefined;
  let compactions = 0;
  const lines: string[] = [];
  return {
    agent: {
      ...agent,
      parseStreamLine: (line) => {
        lines.push(line);
        last = resultEvent(line) ?? last;
        if (isCompaction(line)) compactions += 1;
        return agent.parseStreamLine(line);
      },
    },
    watched: () => ({
      ...(last === undefined ? {} : { result: last }),
      compactions,
      lines: [...lines],
    }),
  };
}

/** A line's `result` event, if it is one. */
function resultEvent(line: string): ResultEvent | undefined {
  // Most lines aren't, and some are long, so it parses only likely ones.
  if (!line.includes('"type":"result"')) return undefined;
  const parsed = RESULT_LINE.safeParse(json(line));
  if (!parsed.success) return undefined;
  const { terminal_reason, is_error, result } = parsed.data;
  return {
    ...(terminal_reason === undefined
      ? {}
      : { terminalReason: terminal_reason }),
    isError: is_error ?? false,
    ...(result === undefined ? {} : { text: result }),
  };
}

/** Whether a line is a `compact_boundary` event. */
function isCompaction(line: string): boolean {
  return (
    line.includes('"compact_boundary"') &&
    COMPACT_BOUNDARY_LINE.safeParse(json(line)).success
  );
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
