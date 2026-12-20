import * as z from "zod";
import type { ImplementerResult } from "../../../domain/agents/implementer-result/implementer-result.ts";

const text = z.string().trim().min(1);

const criteria = z.array(
  z.object({ criterion: text, met: z.boolean(), evidence: text }),
);

const shared = {
  criteria,
  summary: text,
  // It becomes a commit's subject.
  subject: text.regex(/^[^\r\n]*$/, "must be one line").optional(),
};

/**
 * The implementer's structured result, as its prompt describes it: flat JSON
 * keyed on `outcome`, read into the Domain's shape (ADR 0004).
 */
export const IMPLEMENTER_RESULT_SCHEMA = z
  .discriminatedUnion("outcome", [
    z.object({
      outcome: z.literal("done"),
      ...shared,
      criteria: criteria.min(1),
    }),
    z.object({ outcome: z.literal("needs-human"), question: text, ...shared }),
    z.object({
      outcome: z.literal("split-proposed"),
      stories: z
        .array(
          z.object({ title: text, acceptanceCriteria: z.array(text).min(1) }),
        )
        .min(2),
      ...shared,
    }),
  ])
  .transform((json): ImplementerResult => {
    const { summary, subject } = json;
    const rest = {
      criteria: json.criteria,
      summary,
      ...(subject === undefined ? {} : { subject }),
    };
    switch (json.outcome) {
      case "done":
        return { outcome: { kind: "done" }, ...rest };
      case "needs-human":
        return {
          outcome: { kind: "needs-human", question: json.question },
          ...rest,
        };
      case "split-proposed":
        return {
          outcome: { kind: "split-proposed", stories: json.stories },
          ...rest,
        };
      default:
        throw new Error(
          `An outcome of an unknown kind: ${JSON.stringify(json satisfies never)}`,
        );
    }
  });
