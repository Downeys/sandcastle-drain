import type { AgentRunner } from "../../../../src/application/contracts/agent-runner/agent-runner.ts";
import type { ImplementerInput } from "../../../../src/application/contracts/agent-runner/types/implementer-input.ts";
import type { AgentCallOutcome } from "../../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../src/domain/agents/implementer-result/implementer-result.ts";
import type { StepSettings } from "../../../../src/domain/agents/step-settings/step-settings.ts";
import { SETTINGS } from "../constants/settings.ts";
import { STORY_BRANCH } from "../constants/story-branch.ts";

/** Opens the ledger story's sandbox, runs its implementer once, and closes it. */
export async function implementOnce(
  runner: AgentRunner,
  implementerInput: ImplementerInput,
  settings: StepSettings = SETTINGS,
): Promise<AgentCallOutcome<ImplementerResult>> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    return (await opening.sandbox.runImplementer(implementerInput, settings))
      .outcome;
  } finally {
    await opening.sandbox.close();
  }
}
