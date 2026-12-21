import type { AgentProvider } from "@ai-hero/sandcastle";
import { singleQuoted } from "../../utils/single-quoted.ts";

/**
 * Runs the agent's command in its lens copy (GLOSSARY.md), outside the
 * story's clone, so nothing the lens writes or commits reaches the story.
 * sandcastle runs every agent in the clone. A command that can't enter the
 * copy exits 97 before the agent starts.
 */
export function inLensCopy(copy: string, agent: AgentProvider): AgentProvider {
  return {
    ...agent,
    buildPrintCommand: (options) => {
      const inner = agent.buildPrintCommand(options);
      return {
        ...inner,
        command: `cd ${singleQuoted(copy)} || { echo "drain couldn't enter its lens copy" >&2; exit 97; }\n${inner.command}`,
      };
    },
  };
}
