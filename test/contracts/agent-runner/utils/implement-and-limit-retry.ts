import type { AgentRunner } from "../../../../src/application/contracts/agent-runner/agent-runner.ts";
import type { AgentCallOutcome } from "../../../../src/domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../src/domain/agents/implementer-result/implementer-result.ts";
import { implementerInput } from "../constants/implementer-input.ts";
import { SETTINGS } from "../constants/settings.ts";
import { STORY_BRANCH } from "../constants/story-branch.ts";

/**
 * Opens the ledger story's sandbox, runs its implementer, which must hit the
 * subscription limit and report its session, makes one limit retry of it,
 * and closes the sandbox.
 */
export async function implementAndLimitRetry(runner: AgentRunner): Promise<{
  retry: AgentCallOutcome<ImplementerResult>;
  /** The session the retry reported, if any. */
  retrySession: string | undefined;
}> {
  const opening = await runner.openSandbox({
    id: "ledger",
    branch: STORY_BRANCH,
  });
  if (opening.kind !== "opened") throw new Error(JSON.stringify(opening));
  try {
    const { outcome } = await opening.sandbox.runImplementer(
      implementerInput,
      SETTINGS,
    );
    if (outcome.kind !== "rate-limited" || outcome.session === undefined) {
      throw new Error(JSON.stringify(outcome));
    }
    const retry = await opening.sandbox.retryImplementer(
      { kind: "limit-retry", session: outcome.session },
      SETTINGS,
    );
    return { retry: retry.outcome, retrySession: retry.session };
  } finally {
    await opening.sandbox.close();
  }
}
