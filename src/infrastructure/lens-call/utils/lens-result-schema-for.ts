import type * as z from "zod";
import { earlierAnswerProblems } from "../../../domain/review/earlier-finding/earlier-answer-problems.ts";
import type { EarlierFinding } from "../../../domain/review/earlier-finding/earlier-finding.ts";
import { LENS_RESULT_SCHEMA } from "../constants/lens-result-schema.ts";

/**
 * A lens's result schema for one agent call, which also checks that its
 * `earlier` answers each of the lens's earlier findings exactly once, and
 * names no other (ADR 0005). Each problem is an issue at `earlier`, so a
 * result that misses one fails its schema and gets a result retry. zod checks
 * the coverage only once the result's shape is right.
 */
export function lensResultSchemaFor(
  earlier: readonly EarlierFinding[],
): z.ZodType<z.output<typeof LENS_RESULT_SCHEMA>> {
  return LENS_RESULT_SCHEMA.superRefine(({ earlier: answers }, context) => {
    for (const message of earlierAnswerProblems(answers, earlier)) {
      context.addIssue({
        code: "custom",
        message,
        path: ["earlier"],
        input: answers,
      });
    }
  });
}
