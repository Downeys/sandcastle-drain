import * as z from "zod";
import { DISPOSITION_OUTCOMES } from "../../../domain/disposition/constants/disposition-outcomes.ts";

/**
 * The polisher's structured result, as its reply gives it (ADR 0005): a
 * disposition for each finding routed to it, each with a reason that isn't
 * blank. It isn't strict, so a key the agent adds is dropped.
 * `polisherResultSchemaFor` adds the check that the dispositions cover the
 * findings.
 */
export const POLISHER_RESULT_SCHEMA = z.object({
  dispositions: z.array(
    z.object({
      findingId: z.string(),
      outcome: z.enum(DISPOSITION_OUTCOMES),
      reason: z.string().trim().min(1),
    }),
  ),
});
