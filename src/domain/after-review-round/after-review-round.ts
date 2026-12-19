import { agentCallProblem } from "../agent-call-problem/agent-call-problem.ts";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../lens/lens.ts";
import type { LensResult } from "../lens-result/lens-result.ts";
import type { Triage } from "../triage/types/triage.ts";
import { resultProblemText } from "../utils/result-problem-text.ts";

/**
 * What a story run does once every lens of a review round has settled
 * (ADR 0004): the review ends when the round routed nothing to the
 * polisher, or the polisher resolves what it routed.
 *
 * Any lens with a problem makes the story need a human, whatever the others
 * found: an agent call that failed, ended early or left the story out of
 * step, or that has no valid result after its result retries. The reason
 * names each such lens, in the config's order.
 */
export function afterReviewRound({
  lenses,
  triage,
}: {
  /**
   * Each lens's last agent call, after its result retries, in the config's
   * order.
   */
  readonly lenses: readonly {
    readonly lens: Lens;
    readonly call: AgentCallOutcome<LensResult>;
  }[];
  /** Where triage routed the findings of the lenses that returned. */
  readonly triage: Triage;
}):
  | { readonly kind: "reviewed" }
  | { readonly kind: "polish"; readonly findings: readonly Finding[] }
  | { readonly kind: "needs-human"; readonly reason: string } {
  const problems = lenses.flatMap(({ lens, call }) => {
    const problem =
      agentCallProblem(lens, call) ??
      (call.kind === "no-result"
        ? resultProblemText(lens, "lens-result", call.problem)
        : undefined);
    return problem === undefined ? [] : [problem];
  });
  if (problems.length > 0) {
    return { kind: "needs-human", reason: problems.join("; ") };
  }
  if (triage.polisher.length > 0) {
    return { kind: "polish", findings: triage.polisher };
  }
  return { kind: "reviewed" };
}
