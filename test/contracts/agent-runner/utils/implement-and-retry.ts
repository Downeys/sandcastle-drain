import type { AgentRunner } from "../../../../src/application/contracts/agent-runner/agent-runner.ts";
import type { AgentCallOutcome } from "../../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../src/domain/agents/implementer-result/implementer-result.ts";
import type { StepSettings } from "../../../../src/domain/agents/step-settings/step-settings.ts";
import { implementerInput } from "../constants/implementer-input.ts";
import { SETTINGS } from "../constants/settings.ts";
import { STORY_BRANCH } from "../constants/story-branch.ts";

/**
 * Opens the ledger story's sandbox, runs its implementer, which must end
 * without a valid result, retries the result once, and closes the sandbox.
 */
export async function implementAndRetry(
  runner: AgentRunner,
  retriesLeft: number,
  settings: StepSettings = SETTINGS,
): Promise<{
  first: Extract<AgentCallOutcome<ImplementerResult>, { kind: "no-result" }>;
  retry: AgentCallOutcome<ImplementerResult>;
  /** The session the retry reported, if any. */
  retrySession: string | undefined;
  /** The patch of what each call left behind, if it left anything. */
  leftovers: readonly (string | undefined)[];
}> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const call = await opening.sandbox.runImplementer(
      implementerInput,
      settings,
    );
    const first = call.outcome;
    if (first.kind !== "no-result") throw new Error(JSON.stringify(first));
    const retry = await opening.sandbox.retryImplementer(
      {
        kind: "result-retry",
        session: first.session,
        problem: first.problem,
        retriesLeft,
      },
      settings,
    );
    return {
      first,
      retry: retry.outcome,
      retrySession: retry.session,
      leftovers: [call.leftovers, retry.leftovers],
    };
  } finally {
    await opening.sandbox.close();
  }
}
