import { afterPolisher } from "../../../domain/after-polisher/after-polisher.ts";
import type { Changes } from "../../../domain/changes/changes.ts";
import type { Config } from "../../../domain/config/config.ts";
import { declinedFindings } from "../../../domain/declined-findings/declined-findings.ts";
import type { Disposition } from "../../../domain/disposition/disposition.ts";
import type { StoryHeading } from "../../../domain/drain-event/types/story-heading.ts";
import type { Finding } from "../../../domain/finding/finding.ts";
import type { Story } from "../../../domain/story/story.ts";
import type { StorySandbox } from "../../contracts/agent-runner/types/story-sandbox.ts";
import { RESULT_RETRIES } from "../constants/result-retries.ts";
import type { DrainFeatureEvent } from "../types/drain-feature-event.ts";
import type { StoryRunState } from "../types/story-run-state.ts";
import { withResultRetries } from "./with-result-retries.ts";

/**
 * The polisher's step (GLOSSARY.md, ADR 0004, ADR 0005): a fresh session
 * that resolves the findings a review round sent to it, within the story's
 * changes, with its result retries. Its step is saved whatever it came to,
 * with the findings it declined, so they outlive a story that needs a human.
 *
 * Gives back the polisher's dispositions once the story is polished, and
 * goes on to the fix loop, or why it needs a human.
 */
export async function polish(
  sandbox: StorySandbox,
  {
    story,
    findings,
    round,
    changes,
    config,
    state,
    onEvent,
  }: {
    readonly story: Story;
    /**
     * The findings the review round sent to the polisher: those triage
     * routed to it, in its order, then the reopened ones.
     */
    readonly findings: readonly Finding[];
    /** The review round that sent them. */
    readonly round: number;
    /**
     * The story's changes since it left the feature branch, the bounds of
     * its work, in a re-review too.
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
    }
  | { readonly kind: "needs-human"; readonly reason: string }
> {
  const heading: StoryHeading = { id: story.id, title: story.title };
  const settings = config.steps.polisher;
  onEvent({ kind: "step-started", story: heading, step: "polisher", settings });
  const input = { story, findings, changes, fastChecks: config.checks.fast };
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
  // A story is polished only after a call that returned.
  const dispositions =
    outcome.kind === "returned" ? outcome.result.dispositions : [];
  return { kind: "polished", dispositions };
}
