import type { AgentProvider } from "@ai-hero/sandcastle";
import { expect, test } from "vitest";
import { asAgentCall } from "./as-agent-call.ts";

const options = {
  prompt: "Implement the story.",
  dangerouslySkipPermissions: true,
};

test("an agent call's command is drain's marker line, then an export for each variable, then the agent's own command", () => {
  const agent = asAgentCall(inner(), {
    DRAIN_STORY: "ledger",
    DRAIN_NOTE: "it's done",
  });

  expect(agent.buildPrintCommand(options).command).toBe(
    [
      ": drain-agent-call",
      "export DRAIN_STORY='ledger'",
      String.raw`export DRAIN_NOTE='it'\''s done'`,
      "claude --print --model 'claude-stub-5'",
    ].join("\n"),
  );
});

test("an agent call without variables is the marker line, then the agent's own command", () => {
  expect(asAgentCall(inner()).buildPrintCommand(options).command).toBe(
    ": drain-agent-call\nclaude --print --model 'claude-stub-5'",
  );
});

test("an agent call keeps the agent's name and the prompt it sends on stdin", () => {
  const agent = asAgentCall(inner(), { DRAIN_STORY: "ledger" });

  expect({
    name: agent.name,
    stdin: agent.buildPrintCommand(options).stdin,
  }).toEqual({ name: "claude-code", stdin: "Implement the story." });
});

test("refuses an agent that sets variables through its own env, which sandcastle would write before the marker", () => {
  expect(() => asAgentCall(inner({ DRAIN_STORY: "ledger" }))).toThrow(/env/);
});

test.each(["1STORY", "DRAIN-STORY", "DRAIN STORY", "", "DRAIN_STORY=x"])(
  "refuses the variable name %j, which isn't a shell name",
  (name) => {
    expect(() => asAgentCall(inner(), { [name]: "ledger" })).toThrow(
      JSON.stringify(name),
    );
  },
);

/** An agent provider like claudeCode()'s, which sends the prompt on stdin. */
function inner(env: Record<string, string> = {}): AgentProvider {
  return {
    name: "claude-code",
    env,
    captureSessions: true,
    buildPrintCommand: ({ prompt }) => ({
      command: "claude --print --model 'claude-stub-5'",
      stdin: prompt,
    }),
    parseStreamLine: () => [],
  };
}
