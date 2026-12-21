import type { AgentCall } from "../../../domain/agents/agent-call/agent-call.ts";
import type { StepSettings } from "../../../domain/agents/step-settings/step-settings.ts";
import type { StructuredPrompt } from "../../types/structured-prompt.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import { agentFor } from "./agent-for.ts";
import { outcomeOf } from "./outcome-of.ts";
import { runCall } from "./run-call.ts";
import { withFigures } from "./with-figures.ts";

/**
 * Runs an agent call that ends with a structured result, with its step's
 * settings, and reads the result as every step's is read (ADR 0004): the
 * last block tagged for the step, checked against the step's schema. It
 * gives back the call with what it took (ADR 0008).
 */
export async function structuredCall<R>(
  open: OpenSandbox,
  settings: StepSettings,
  { tag, schema, extraArgs, ...call }: StructuredPrompt<R>,
): Promise<AgentCall<R>> {
  const agent = agentFor(settings, extraArgs);
  return withFigures(open, await runCall(open, { ...call, agent }), (end) =>
    outcomeOf(end, tag, schema),
  );
}
