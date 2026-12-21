import * as z from "zod";
import { CATEGORIES } from "../../../domain/review/category/constants/categories.ts";
import { EVIDENCE_SOURCES } from "../../../domain/review/finding/constants/evidence-sources.ts";

/**
 * A lens's structured result, as its reply gives it (ADR 0005): findings
 * without drain's ids, and what became of the previous round's. It isn't
 * strict, so a key the agent adds, such as an id or a lens of its own, is
 * dropped. A finding's file, lines and evidence may be missing or null, its
 * suggested fix is `""` when it's missing, and `previous` is `[]`.
 */
export const LENS_RESULT_SCHEMA = z.object({
  findings: z.array(
    z.object({
      category: z.enum(CATEGORIES),
      summary: z.string(),
      file: z.string().nullish(),
      lines: z.union([z.string(), z.int()]).nullish(),
      evidence: z
        .object({ source: z.enum(EVIDENCE_SOURCES), quote: z.string() })
        .nullish(),
      suggestedFix: z.string().nullish(),
    }),
  ),
  previous: z
    .array(z.object({ id: z.string(), resolved: z.boolean() }))
    .default([]),
});
