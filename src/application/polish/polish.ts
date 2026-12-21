import { afterPolisher } from "../../domain/agents/polisher-result/after-polisher.ts";
import type { Changes } from "../../domain/review/changes/changes.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { declinedFindings } from "../../domain/review/declined-finding/declined-findings.ts";
import type { Disposition } from "../../domain/review/disposition/disposition.ts";
import type { Finding } from "../../domain/review/finding/finding.ts";
import type { StoryOrFeature } from "../contracts/agent-runner/types/story-or-feature.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
import { RESULT_RETRIES } from "../with-result-retries/constants/result-retries.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { headingOf } from "../utils/heading-of.ts";
import { withResultRetries } from "../with-result-retries/with-result-retries.ts";
import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";

/**
 * The polisher's step (GLOSSARY.md, ADR 0004, ADR 0005): a fresh session
 * that resolves the findings a review round sent to it, within the story's
 * changes, or the feature's in the feature review, with its result retries.
 * Its step is saved whatever it came to, with the findings it declined, so
 * they outlive a story that needs a human.
 *
 * Gives back the polisher's dispositions, and the subject it proposes if
 * any, once the work is polished and goes on to the fix loop, or why it
 * needs a human.
 */
export async function polish(
  sandbox: StorySandbox,
  {
    work,
    findings,
    round,
    changes,
    config,
    state,
    onEvent,
  }: {
    /** The story the polisher works on, or the feature in the feature review. */
    readonly work: StoryOrFeature;
    /**
     * The findings the review round sent to the polisher: those triage
     * routed to it, in its order, then the reopened ones.
     */
    readonly findings: readonly Finding[];
    /** The review round that sent them. */
    readonly round: number;
    /**
     * The story's changes since it left the feature branch, in a re-review
     * too, or the feature's since it left main: the bounds of its work.
     */
    readonly changes: Changes;
    readonly config: Config;
    /** Where each step it completes is saved. */
    readonly state: Pick<StoryRunState, "completed">;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<
  | {
      readonly kind: "polished";
      /** The polisher's answer to each finding, as its result gives them. */
      readonly dispositions: readonly Disposition[];
      /** The subject the polisher proposes for the commit of its fixes. */
      readonly subject?: string;
    }
  | NeedsHuman
> {
  const heading = headingOf(work);
  const settings = config.steps.polisher;
  onEvent({ kind: "step-started", story: heading, step: "polisher", settings });
  const input = { ...work, findings, changes, fastChecks: config.checks.fast };
  const { outcome, session } = await withResultRetries(
    () => sandbox.runPolisher(input, settings),
    (retry) => sandbox.retryPolisher(findings, retry, settings),
    {
      onCall: (call) => {
        onEvent({
          kind: "agent-call-ended",
          story: heading,
          step: "polisher",
          settings,
          call,
        });
      },
      onRetry: (retry, problem) => {
        onEvent({
          kind: "result-retry-started",
          story: heading,
          step: "polisher",
          retry,
          retries: RESULT_RETRIES,
          problem,
        });
      },
    },
  );
  onEvent({
    kind: "step-ended",
    story: heading,
    step: "polisher",
    call: outcome,
  });
  await state.completed({
    step: "polisher",
    round,
    outcome,
    ...(session === undefined ? {} : { session }),
    declined:
      outcome.kind === "returned"
        ? declinedFindings(findings, outcome.result.dispositions)
        : [],
  });
  const next = afterPolisher(outcome);
  if (next.kind === "needs-human") return next;
  // Work is polished only after a call that returned.
  if (outcome.kind !== "returned") {
    throw new Error(`afterPolisher passed over a call that ${outcome.kind}.`);
  }
  const { dispositions, subject } = outcome.result;
  return {
    kind: "polished",
    dispositions,
    ...(subject === undefined ? {} : { subject }),
  };
}
