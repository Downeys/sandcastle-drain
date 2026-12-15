import type { AgentProvider } from "@ai-hero/sandcastle";
import { expect, test } from "vitest";
import { watchingResult } from "./watching-result.ts";

const INIT = JSON.stringify({
  type: "system",
  subtype: "init",
  session_id: "5e55a0b1-1ed9-4c4e-8f00-000000000001",
});

test("gives undefined before the agent call's stream has a result event", () => {
  const watched = watchingResult(inner());

  watched.agent.parseStreamLine(INIT);

  expect(watched.result()).toBeUndefined();
});

test("keeps the last result event of the stream, with its terminal reason, error flag and text", () => {
  const watched = watchingResult(inner());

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
    watched.agent.parseStreamLine(line);
  }

  expect(watched.result()).toEqual({
    terminalReason: "max_turns",
    isError: true,
    text: "",
  });
});

test("reads a result event without a terminal reason or text, and with no error flag, as no error", () => {
  const watched = watchingResult(inner());

  watched.agent.parseStreamLine(resultLine({}));

  expect(watched.result()).toEqual({ isError: false });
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
  const watched = watchingResult(inner());

  watched.agent.parseStreamLine(line);

  expect(watched.result()).toBeUndefined();
});

test("hands each line to the agent's own parser, and gives back what it parsed", () => {
  const watched = watchingResult(inner());
  const line = resultLine({ terminal_reason: "completed", result: "Done." });

  expect(watched.agent.parseStreamLine(line)).toEqual([
    { type: "text", text: line },
  ]);
  expect(watched.agent.parseStreamLine("Interrupted.")).toEqual([
    { type: "text", text: "Interrupted." },
  ]);
});

test("keeps the rest of the agent as it was", () => {
  const agent = inner();

  const watched = watchingResult(agent).agent;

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
