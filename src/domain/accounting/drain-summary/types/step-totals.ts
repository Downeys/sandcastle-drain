import type { AgentCallOutcome } from "../../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { CheckTier } from "../../../checks/check-tier/check-tier.ts";
import type { AgentStep } from "../../../agents/agent-step/agent-step.ts";
import type { Totals } from "./totals.ts";

/**
 * The time and tokens of one step's agent calls, or of one check tier's
 * check runs, in a story or the feature review.
 */
export type StepTotals =
  | {
      readonly kind: "agent-calls";
      readonly step: AgentStep;
      /**
       * Each agent call's transcript, as a POSIX path from the drain's
       * folder, and what the call came to, in the order the calls started:
       * by the number that starts each transcript's file name.
       */
      readonly calls: readonly {
        readonly transcript: string;
        readonly outcome: AgentCallOutcome<unknown>["kind"];
      }[];
      readonly totals: Totals;
    }
  | {
      readonly kind: "check-runs";
      readonly tier: CheckTier;
      readonly totals: Totals;
    };
