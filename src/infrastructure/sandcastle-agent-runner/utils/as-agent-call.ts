import type { AgentProvider } from "@ai-hero/sandcastle";
import { AGENT_CALL_MARKER } from "../constants/agent-call-marker.ts";

/** A name the shell can export, as sandcastle's own check for `env` has it. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * Marks an agent's command as an agent call, and sets the agent call's
 * variables after the marker (ADR 0003). Wrap it outermost.
 *
 * The agent must have no `env`. sandcastle writes that as
 * `export NAME='value'; ` in front of the whole command, marker included, so
 * the call would no longer be recognized.
 */
export function asAgentCall(
  agent: AgentProvider,
  variables: Readonly<Record<string, string>> = {},
): AgentProvider {
  if (Object.keys(agent.env).length > 0) {
    throw new Error(
      `The agent ${agent.name} sets variables through its env. Set an agent call's variables through asAgentCall instead.`,
    );
  }
  const names = Object.keys(variables);
  const invalid = names.filter((name) => !VARIABLE_NAME.test(name));
  if (invalid.length > 0) {
    throw new Error(
      `An agent call's variable names must match ${VARIABLE_NAME.source}: ${invalid.map((name) => JSON.stringify(name)).join(", ")}`,
    );
  }
  const exports = Object.entries(variables).map(
    ([name, value]) => `export ${name}=${singleQuoted(value)}\n`,
  );
  return {
    ...agent,
    buildPrintCommand: (options) => {
      const inner = agent.buildPrintCommand(options);
      return {
        ...inner,
        command: `${AGENT_CALL_MARKER}\n${exports.join("")}${inner.command}`,
      };
    },
  };
}

/** A value as one sh word, which the shell takes as it is. */
function singleQuoted(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}
