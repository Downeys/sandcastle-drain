import type { AgentCall } from "../../../domain/agents/agent-call/agent-call.ts";
import type { StepSettings } from "../../../domain/agents/step-settings/step-settings.ts";
import type { PlainCall } from "../../types/plain-call.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import { agentFor } from "./agent-for.ts";
import { runCall } from "./run-call.ts";
import { withFigures } from "./with-figures.ts";

/**
 * Runs an agent call that gives no structured result, such as the fixer's,
 * with its step's settings. What it comes to is its commits. It gives back
 * the call with what it took (ADR 0008).
 */
export async function runPlainCall(
  open: OpenSandbox,
  settings: StepSettings,
  { extraArgs, ...call }: PlainCall,
): Promise<AgentCall<null>> {
  const agent = agentFor(settings, extraArgs);
  return withFigures(open, await runCall(open, { ...call, agent }), (end) =>
    end.kind === "ran"
      ? { kind: "returned", result: null, commits: end.run.commits.length }
      : end,
  );
}
