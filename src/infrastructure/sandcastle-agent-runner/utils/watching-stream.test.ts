import type { AgentProvider } from "@ai-hero/sandcastle";
import { expect, test } from "vitest";
import { watchingStream } from "./watching-stream.ts";

const INIT = JSON.stringify({
  type: "system",
  subtype: "init",
  session_id: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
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
