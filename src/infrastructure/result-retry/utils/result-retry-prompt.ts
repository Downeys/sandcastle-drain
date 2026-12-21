import type { ResultRetry } from "../../../application/contracts/agent-runner/types/result-retry.ts";

/**
 * What a result retry sends back (ADR 0004): sandcastle 0.19's text for an
 * `Output.object` retry, word for word. Only its parser detail is drain's
 * own: the JSON parser's message or zod's prettified errors, where sandcastle
 * sends zod's issues as JSON, and `{}` for a JSON error.
 */
export function resultRetryPrompt(
  tag: string,
  { problem, retriesLeft }: ResultRetry,
): string {
  const found =
    problem.kind === "missing"
      ? {
          what: `Structured output tag <${tag}> not found in agent output`,
          detail: "(no parser detail)",
          block: "(no matching tag was emitted)",
        }
      : {
          what:
            problem.kind === "invalid-json"
              ? `Structured output tag <${tag}> contains invalid JSON`
              : `Structured output tag <${tag}> failed schema validation`,
          detail: problem.detail,
          block: problem.block,
        };
  return `Your previous response did not produce valid structured output.

Retries remaining after this attempt: ${retriesLeft}.

Problem:
${found.what}

Parser detail:
${found.detail}

Previous matched output:
${found.block}

Emit only a corrected <${tag}> block. Do not change files or run commands.`;
}
