import type { AgentProvider } from "@ai-hero/sandcastle";
import { expect, test } from "vitest";
import { watchingStream } from "./watching-stream.ts";

const SESSION = "5e55a0b1-1ed9-4c4e-8f00-000000000001";

const INIT = JSON.stringify({
  type: "system",
  subtype: "init",
  session_id: SESSION,
});

const COMPACT_BOUNDARY = JSON.stringify({
  type: "system",
  subtype: "compact_boundary",
  compact_metadata: { trigger: "auto", pre_tokens: 160_000 },
});

test("gives undefined before the agent call's stream has a result event", () => {
  const stream = watchingStream(inner());

  stream.agent.parseStreamLine(INIT);

  expect(stream.watched().result).toBeUndefined();
});

test("keeps the last result event of the stream, with its terminal reason, error flag and text", () => {
  const stream = watchingStream(inner());

  for (const line of [
    INIT,
    resultLine({
      is_error: false,
      terminal_reason: "completed",
      result: "First.",
    }),
    resultLine({
      subtype: "error_max_turns",
      is_error: true,
      terminal_reason: "max_turns",
      result: "",
    }),
  ]) {
    stream.agent.parseStreamLine(line);
  }

  expect(stream.watched().result).toEqual({
    terminalReason: "max_turns",
    isError: true,
    text: "",
  });
});

test("reads a result event without a terminal reason or text, and with no error flag, as no error", () => {
  const stream = watchingStream(inner());

  stream.agent.parseStreamLine(resultLine({}));

  expect(stream.watched().result).toEqual({ isError: false });
});

test("reads the result event's session and turns, and each model's tokens and cost, for the session and for this call", () => {
  const stream = watchingStream(inner());

  stream.agent.parseStreamLine(
    resultLine({
      is_error: false,
      terminal_reason: "completed",
      result: "Done.",
      session_id: SESSION,
      num_turns: 7,
      modelUsage: {
        "claude-opus-5-5": modelUsage(5_000, 40_000, 900_000, 120_000, 6.5),
        "claude-haiku-5-5": modelUsage(3_000, 500, 20_000, 4_000, 0.125),
      },
      model_usage_since_last_result: {
        "claude-opus-5-5": modelUsage(1_200, 18_000, 400_000, 60_000, 2.25),
      },
    }),
  );

  expect(stream.watched().result).toEqual({
    terminalReason: "completed",
    isError: false,
    text: "Done.",
    sessionId: SESSION,
    turns: 7,
    modelUsage: {
      "claude-opus-5-5": {
        input: 5_000,
        output: 40_000,
        cacheRead: 900_000,
        cacheWrite: 120_000,
        costUsd: 6.5,
      },
      "claude-haiku-5-5": {
        input: 3_000,
        output: 500,
        cacheRead: 20_000,
        cacheWrite: 4_000,
        costUsd: 0.125,
      },
    },
    sinceLastResult: {
      "claude-opus-5-5": {
        input: 1_200,
        output: 18_000,
        cacheRead: 400_000,
        cacheWrite: 60_000,
        costUsd: 2.25,
      },
    },
  });
});

test("drops the figures of a result event that have the wrong shape, and keeps its terminal reason, error flag and text", () => {
  const stream = watchingStream(inner());

  stream.agent.parseStreamLine(
    resultLine({
      subtype: "error_max_turns",
      is_error: true,
      terminal_reason: "max_turns",
      result: "Stopped.",
      session_id: 5,
      num_turns: "thirty",
      modelUsage: { "claude-opus-5-5": { inputTokens: "many" } },
      model_usage_since_last_result: [modelUsage(1, 2, 3, 4, 0.5)],
    }),
  );

  expect(stream.watched().result).toEqual({
    terminalReason: "max_turns",
    isError: true,
    text: "Stopped.",
  });
});

test("gives the session of the stream's system/init event", () => {
  const stream = watchingStream(inner());

  for (const line of [INIT, COMPACT_BOUNDARY]) {
    stream.agent.parseStreamLine(line);
  }

  expect(stream.watched().session).toBe(SESSION);
});

test("gives the session of the stream's result event, when it has no system/init event", () => {
  const stream = watchingStream(inner());

  for (const line of [
    COMPACT_BOUNDARY,
    resultLine({ terminal_reason: "completed", session_id: SESSION }),
  ]) {
    stream.agent.parseStreamLine(line);
  }

  expect(stream.watched().session).toBe(SESSION);
});

test("gives no session when the stream has shown none", () => {
  const stream = watchingStream(inner());

  for (const line of [
    COMPACT_BOUNDARY,
    "Interrupted.",
    resultLine({ terminal_reason: "completed" }),
  ]) {
    stream.agent.parseStreamLine(line);
  }

  expect(stream.watched()).not.toHaveProperty("session");
});

test.each([
  ["a session that isn't a string", 5],
  ["an empty session", ""],
])(
  "passes over a system/init event with %s, for the result event's session",
  (_, session) => {
    const stream = watchingStream(inner());

    for (const line of [
      JSON.stringify({ type: "system", subtype: "init", session_id: session }),
      resultLine({ terminal_reason: "completed", session_id: SESSION }),
    ]) {
      stream.agent.parseStreamLine(line);
    }

    expect(stream.watched().session).toBe(SESSION);
  },
);

test("counts the stream's compactions, and nothing else", () => {
  const stream = watchingStream(inner());

  for (const line of [
    INIT,
    COMPACT_BOUNDARY,
    JSON.stringify({ type: "assistant", message: { content: [] } }),
    COMPACT_BOUNDARY,
    JSON.stringify({ type: "system", subtype: "status", status: "compacting" }),
    resultLine({ terminal_reason: "completed" }),
  ]) {
    stream.agent.parseStreamLine(line);
  }

  expect(stream.watched().compactions).toBe(2);
});

test("keeps every line of the stream as it was given, in order, JSON or not", () => {
  const stream = watchingStream(inner());
  const lines = [
    INIT,
    COMPACT_BOUNDARY,
    "Interrupted.",
    "",
    resultLine({ terminal_reason: "completed", result: "Done." }),
  ];

  for (const line of lines) stream.agent.parseStreamLine(line);

  expect(stream.watched().lines).toEqual(lines);
});

test.each([
  ["a line that isn't JSON", "Interrupted."],
  ["a cut-off result line", '{"type":"result","is_error":true,"termin'],
  [
    "another event",
    JSON.stringify({ type: "assistant", message: { content: [] } }),
  ],
  [
    "a result line with fields of the wrong type",
    JSON.stringify({ type: "result", is_error: "yes", terminal_reason: 3 }),
  ],
  ["JSON that isn't an object", '[{"type":"result"}]'],
])("passes over %s", (_, line) => {
  const stream = watchingStream(inner());

  stream.agent.parseStreamLine(line);

  expect(stream.watched().result).toBeUndefined();
});

test("hands each line to the agent's own parser, and gives back what it parsed", () => {
  const stream = watchingStream(inner());
  const line = resultLine({ terminal_reason: "completed", result: "Done." });

  expect(stream.agent.parseStreamLine(line)).toEqual([
    { type: "text", text: line },
  ]);
  expect(stream.agent.parseStreamLine("Interrupted.")).toEqual([
    { type: "text", text: "Interrupted." },
  ]);
});

test("keeps the rest of the agent as it was", () => {
  const agent = inner();

  const watched = watchingStream(agent).agent;

  expect({
    name: watched.name,
    command: watched.buildPrintCommand({
      prompt: "Implement the story.",
      dangerouslySkipPermissions: true,
    }),
  }).toEqual({
    name: "claude-code",
    command: { command: "claude --print", stdin: "Implement the story." },
  });
});

/** An agent whose parser gives each line back as text. */
function inner(): AgentProvider {
  return {
    name: "claude-code",
    env: {},
    captureSessions: false,
    buildPrintCommand: ({ prompt }) => ({
      command: "claude --print",
      stdin: prompt,
    }),
    parseStreamLine: (line) => [{ type: "text", text: line }],
  };
}

/** A `result` event's line, as Claude Code prints it, with these fields. */
function resultLine(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({ type: "result", ...fields });
}

/**
 * One model's entry in a `result` event's usage maps, as Claude Code prints
 * it, with keys drain doesn't read among them.
 */
function modelUsage(
  inputTokens: number,
  outputTokens: number,
  cacheReadInputTokens: number,
  cacheCreationInputTokens: number,
  costUSD: number,
) {
  return {
    inputTokens,
    outputTokens,
    cacheReadInputTokens,
    cacheCreationInputTokens,
    webSearchRequests: 0,
    costUSD,
    contextWindow: 200_000,
    maxOutputTokens: 32_000,
  };
}
