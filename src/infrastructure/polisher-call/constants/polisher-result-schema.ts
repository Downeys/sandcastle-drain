import * as z from "zod";
import { DISPOSITION_OUTCOMES } from "../../../domain/review/disposition/constants/disposition-outcomes.ts";

const text = z.string().trim().min(1);

/**
 * The polisher's structured result, as its reply gives it (ADR 0005): a
 * disposition for each finding routed to it, each with a reason that isn't
 * blank, and the one-line subject it may propose for its commit. It isn't
 * strict, so a key the agent adds is dropped. `polisherResultSchemaFor` adds
 * the check that the dispositions cover the findings, and reads it into the
 * Domain's shape.
 */
export const POLISHER_RESULT_SCHEMA = z.object({
  dispositions: z.array(
    z.object({
      findingId: z.string(),
      outcome: z.enum(DISPOSITION_OUTCOMES),
      reason: text,
    }),
  ),
  // It becomes a commit's subject.
  subject: text.regex(/^[^\r\n]*$/, "must be one line").optional(),
});
