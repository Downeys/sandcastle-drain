import type { AgentCallOutcome } from "../../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { CheckRun } from "../../../checks/check-run/check-run.ts";
import type { FailureFingerprint } from "../../../checks/failure-fingerprint/failure-fingerprint.ts";
import type { Finding } from "../../../review/finding/finding.ts";
import type { ImplementerResult } from "../../../agents/implementer-result/implementer-result.ts";
import type { Lens } from "../../../agents/lens/lens.ts";
import type { LensResult } from "../../../agents/lens-result/lens-result.ts";
import type { PolisherResult } from "../../../agents/polisher-result/polisher-result.ts";
import type { TriagedFindings } from "../../../review/triage/types/triaged-findings.ts";
import type { DeclinedFinding } from "../../../review/declined-finding/declined-finding.ts";

/**
 * A step (GLOSSARY.md) that a story run has completed, with what it came to.
 */
export type CompletedStep =
  | {
      readonly step: "implementer";
      /**
       * The outcome of the step's last agent call, whose commits count those
       * of all the step's agent calls.
       */
      readonly outcome: AgentCallOutcome<ImplementerResult>;
      /**
       * The session (GLOSSARY.md) of the step's last agent call, which a
       * later step can resume. Missing when that call reported none.
       */
      readonly session?: string;
    }
  | {
      /** One round of the fix loop's full checks (GLOSSARY.md). */
      readonly step: "full-checks";
      /**
       * Which round: 0 after the implementer or the polisher, and k after the
       * fixer's k-th agent call. A fix loop after a polish counts from 0
       * again.
       */
      readonly round: number;
      /** Each full check's outcome, in the order they ran. */
      readonly checks: readonly {
        /** The check's name. */
        readonly check: string;
        readonly outcome: CheckRun["outcome"];
      }[];
      /** The round's failure fingerprint. Missing when every check passed. */
      readonly fingerprint?: FailureFingerprint;
    }
  | {
      readonly step: "fixer";
      /** The fix loop's round this call starts: k for the fixer's k-th call. */
      readonly round: number;
      readonly outcome: AgentCallOutcome<null>;
      /**
       * The call's session, which the next round's fixer call resumes.
       * Missing when the call reported none.
       */
      readonly session?: string;
    }
  | {
      /** A review round (GLOSSARY.md), saved once every lens has settled. */
      readonly step: "review-round";
      /** Which round: 1 for a story's first, then each re-review. */
      readonly round: number;
      /** The story branch's tip on the host, whose changes the lenses reviewed. */
      readonly head: string;
      /** The sandbox's commit that each lens copy started from. */
      readonly sandboxHead: string;
      /** Each lens that applied, in the config's order, with its last agent call. */
      readonly lenses: readonly {
        readonly lens: Lens;
        readonly outcome: AgentCallOutcome<LensResult>;
        /**
         * The session of the lens's last agent call. Missing when that call
         * reported none. A re-review starts each lens in a new session.
         */
        readonly session?: string;
      }[];
      /** Where triage routed the round's new findings. */
      readonly polisher: TriagedFindings["polisher"];
      readonly deferred: TriagedFindings["deferred"];
      readonly dropped: TriagedFindings["dropped"];
      /**
       * The reopened findings (GLOSSARY.md), in the config's order of lenses,
       * which went to the polisher after `polisher`'s. Empty in a story's
       * first round.
       */
      readonly reopened: readonly Finding[];
    }
  | {
      /**
       * The polisher's step, saved whatever it came to, so its declined
       * findings outlive a story that needs a human.
       */
      readonly step: "polisher";
      /** The review round whose routed findings it answers: 1 for the first. */
      readonly round: number;
      /**
       * The outcome of the step's last agent call, whose commits count those
       * of all the step's agent calls.
       */
      readonly outcome: AgentCallOutcome<PolisherResult>;
      /**
       * The session of the step's last agent call. Missing when that call
       * reported none.
       */
      readonly session?: string;
      /**
       * The findings it declined to fix, with its reasons, in triage's
       * order. Empty when it returned no result.
       */
      readonly declined: readonly DeclinedFinding[];
    };
