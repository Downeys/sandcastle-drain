import { AGENT_CALL_MARKER } from "../../../../src/infrastructure/sandcastle-agent-runner/constants/agent-call-marker.ts";

/** Whether a sandbox command starts with drain's agent-call marker line. */
export function isAgentCall(command: string): boolean {
  return command.startsWith(`${AGENT_CALL_MARKER}\n`);
}
