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

/**
 * An agent whose agent call's last `result` event the runner can read
 * (ADR 0004). sandcastle reads that event but keeps only its text, and only
 * its file logging hands the stream on. So this wraps the agent's
 * `parseStreamLine`, which sandcastle calls on every line of stdout: each
 * line still goes to the agent's own parser, as it is, and a line that is a
 * `result` event is kept. Wrap it innermost, since the other wrappers keep
 * the parser they're given.
 */
export function watchingResult(agent: AgentProvider): {
  readonly agent: AgentProvider;
  /** The last `result` event so far, if there's been one. */
  readonly result: () => ResultEvent | undefined;
} {
  let last: ResultEvent | undefined;
  return {
    agent: {
      ...agent,
      parseStreamLine: (line) => {
        last = resultEvent(line) ?? last;
        return agent.parseStreamLine(line);
      },
    },
    result: () => last,
  };
}

/** A line's `result` event, if it is one. */
function resultEvent(line: string): ResultEvent | undefined {
  // Most lines aren't, and some are long, so it parses only likely ones.
  if (!line.startsWith("{") || !line.includes('"type":"result"')) {
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return undefined;
  }
  const parsed = RESULT_LINE.safeParse(json);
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
