import { agentCallProblem } from "../../agents/agent-call-outcome/agent-call-problem.ts";
import type { AgentCallOutcome } from "../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { Finding } from "../finding/finding.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { TriagedFindings } from "../triage/types/triaged-findings.ts";
import { resultProblemText } from "../../agents/agent-call-outcome/result-problem-text.ts";
import type { NeedsHuman } from "../../drains/needs-human/needs-human.ts";

/**
 * What a story run does once every lens of a review round has settled
 * (ADR 0004): the review ends when the round sends nothing to the polisher,
 * or the polisher resolves what triage routed to it, then the reopened
 * findings.
 *
 * Any lens with a problem makes the story need a human, whatever the others
 * found: an agent call that failed, ended early or left the story out of
 * step, or that has no valid result after its result retries. The reason
 * names each such lens, in the config's order.
 */
export function afterReviewRound({
  lenses,
  triage,
  reopened,
}: {
  /**
   * Each lens's last agent call, after its result retries, in the config's
   * order.
   */
  readonly lenses: readonly {
    readonly lens: Lens;
    readonly call: AgentCallOutcome<LensResult>;
  }[];
  /** Where triage routed the new findings of the lenses that returned. */
  readonly triage: TriagedFindings;
  /**
   * The reopened findings (GLOSSARY.md) of the lenses that returned, in the
   * config's order of lenses.
   */
  readonly reopened: readonly Finding[];
}):
  | { readonly kind: "reviewed" }
  | { readonly kind: "polish"; readonly findings: readonly Finding[] }
  | NeedsHuman {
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
  const findings = [...triage.polisher, ...reopened];
  if (findings.length > 0) return { kind: "polish", findings };
  return { kind: "reviewed" };
}
