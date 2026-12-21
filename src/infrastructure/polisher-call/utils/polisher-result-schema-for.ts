import type * as z from "zod";
import { dispositionProblems } from "../../../domain/review/disposition/disposition-problems.ts";
import type { Finding } from "../../../domain/review/finding/finding.ts";
import type { PolisherResult } from "../../../domain/agents/polisher-result/polisher-result.ts";
import { POLISHER_RESULT_SCHEMA } from "../constants/polisher-result-schema.ts";

/**
 * The polisher's result schema for one agent call, which also checks that
 * the dispositions answer each of these routed findings exactly once
 * (ADR 0005). Each problem is an issue at `dispositions`, so a result that
 * misses a finding fails its schema and gets a result retry. zod checks the
 * coverage only once the result's shape is right. A result without a
 * subject has none.
 */
export function polisherResultSchemaFor(
  findings: readonly Finding[],
): z.ZodType<PolisherResult> {
  return POLISHER_RESULT_SCHEMA.superRefine(({ dispositions }, context) => {
    for (const message of dispositionProblems(dispositions, findings)) {
      context.addIssue({
        code: "custom",
        message,
        path: ["dispositions"],
        input: dispositions,
      });
    }
  }).transform(({ dispositions, subject }): PolisherResult => ({
    dispositions,
    ...(subject === undefined ? {} : { subject }),
  }));
}
