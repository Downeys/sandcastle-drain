import type { ResultProblem } from "./types/result-problem.ts";
import type { AgentStep } from "../agent-step/agent-step.ts";
import { stepName } from "../agent-step/step-name.ts";

/**
 * Why a step's structured result is no use, in words for a person: `tag` is
 * the result's block, such as `implementer-result`.
 */
export function resultProblemText(
  step: AgentStep,
  tag: string,
  problem: ResultProblem,
): string {
  const name = stepName(step);
  switch (problem.kind) {
    case "missing":
      return `the ${name}'s reply has no <${tag}> block`;
    case "invalid-json":
      return `the ${name}'s result isn't valid JSON: ${problem.detail}`;
    case "fails-schema":
      return `the ${name}'s result doesn't match its schema: ${problem.detail}`;
    default:
      throw new Error(
        `A result problem of an unknown kind: ${JSON.stringify(problem satisfies never)}`,
      );
  }
}
