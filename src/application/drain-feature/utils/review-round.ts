import { afterReviewRound } from "../../../domain/after-review-round/after-review-round.ts";
import type { AgentCallOutcome } from "../../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { Changes } from "../../../domain/changes/changes.ts";
import type { CheckRun } from "../../../domain/check-run/check-run.ts";
import type { Config } from "../../../domain/config/config.ts";
import type { StoryHeading } from "../../../domain/drain-event/types/story-heading.ts";
import type { Finding } from "../../../domain/finding/finding.ts";
import type { Lens } from "../../../domain/lens/lens.ts";
import type { LensResult } from "../../../domain/lens-result/lens-result.ts";
import { lensesThatApply } from "../../../domain/lenses-that-apply/lenses-that-apply.ts";
import type { Story } from "../../../domain/story/story.ts";
import { triage } from "../../../domain/triage/triage.ts";
import type { StorySandbox } from "../../contracts/agent-runner/types/story-sandbox.ts";
import { RESULT_RETRIES } from "../constants/result-retries.ts";
import type { DrainFeatureEvent } from "../types/drain-feature-event.ts";
import type { StoryRunState } from "../types/story-run-state.ts";
import { withResultRetries } from "./with-result-retries.ts";

/** A lens's step, once its last agent call has settled. */
type LensStep = {
  readonly lens: Lens;
  readonly outcome: AgentCallOutcome<LensResult>;
  readonly session?: string;
};

/**
 * A story's review round (GLOSSARY.md, ADR 0004, ADR 0005). The lenses that
 * apply review the story's changes together, each in a lens copy of its own
 * and with its own step settings, and each with its result retries. drain
 * waits for every lens to settle, then removes the copies, triages the
 * findings, and saves the round as one step.
 *
 * The story needs a human when no lens copies can be added, when any lens
 * has a problem, or, until drain has a polisher, when triage routes any
 * finding to the polisher. A round with no lens that applies reviews nothing.
 *
 * A lens that throws stops the round once every other lens has settled: the
 * copies are removed, and the first error is thrown again.
 */
export async function reviewRound(
  sandbox: StorySandbox,
  {
    story,
    changes,
    latest,
    config,
    state,
    onEvent,
  }: {
    readonly story: Story;
    /** The story's changes since it left the feature branch. */
    readonly changes: Changes;
    /** The latest run of each full check, which all passed. */
    readonly latest: readonly CheckRun[];
    readonly config: Config;
    readonly state: StoryRunState;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<
  | { readonly kind: "reviewed" }
  | { readonly kind: "needs-human"; readonly reason: string }
> {
  const heading: StoryHeading = { id: story.id, title: story.title };
  const changedFiles = changes.files.map(({ path }) => path);
  const { applying, notApplicable } = lensesThatApply(config.lenses, {
    changedFiles,
    uiFiles: config.uiFiles,
  });
  if (applying.length === 0) return { kind: "reviewed" };
  const round = 1;
  onEvent({
    kind: "review-round-started",
    story: heading,
    round,
    lenses: applying,
    notApplicable,
  });
  const added = await sandbox.addLensCopies(applying);
  if (added.kind === "failed") {
    return {
      kind: "needs-human",
      reason: `its lens copies couldn't be added: ${added.reason}`,
    };
  }
  const { copies } = added;
  for (const lens of applying) {
    onEvent({
      kind: "step-started",
      story: heading,
      step: lens,
      settings: config.steps.lenses[lens],
    });
  }
  const input = { story, changes, fullChecks: latest };
  // Every lens settles before the copies go, so none is removed under a
  // running agent.
  const settled = await Promise.allSettled(
    applying.map(async (lens): Promise<LensStep> => {
      const settings = config.steps.lenses[lens];
      const { outcome, session } = await withResultRetries(
        () => copies.runLens(lens, input, settings),
        (retry) => copies.retryLens(lens, retry, settings),
        {
          onCall: (call) => {
            onEvent({
              kind: "agent-call-ended",
              story: heading,
              step: lens,
              settings,
              call,
            });
          },
          onRetry: (retry, problem) => {
            onEvent({
              kind: "result-retry-started",
              story: heading,
              step: lens,
              retry,
              retries: RESULT_RETRIES,
              problem,
            });
          },
        },
      );
      return { lens, outcome, ...(session === undefined ? {} : { session }) };
    }),
  );
  const steps: LensStep[] = [];
  for (const each of settled) {
    if (each.status === "rejected") {
      // The lens's error is the one that counts, so an error removing the
      // copies is dropped.
      await copies.remove().catch(() => undefined);
      throw each.reason;
    }
    steps.push(each.value);
  }
  await copies.remove();

  for (const { lens, outcome } of steps) {
    onEvent({ kind: "step-ended", story: heading, step: lens, call: outcome });
  }
  const routed = triage(
    steps.flatMap(({ outcome }) =>
      outcome.kind === "returned" ? outcome.result.findings : [],
    ),
    changedFiles,
  );
  await state.completed({
    step: "review-round",
    round,
    head: changes.head,
    sandboxHead: copies.sandboxHead,
    lenses: steps,
    ...routed,
  });
  onEvent({
    kind: "review-round-ended",
    story: heading,
    round,
    triage: routed,
  });

  const next = afterReviewRound({
    lenses: steps.map(({ lens, outcome }) => ({ lens, call: outcome })),
    triage: routed,
  });
  switch (next.kind) {
    case "reviewed":
    case "needs-human":
      return next;
    case "polish":
      return { kind: "needs-human", reason: polishReason(next.findings) };
    default:
      throw new Error(
        `A review round's next move of an unknown kind: ${JSON.stringify(next satisfies never)}`,
      );
  }
}

/**
 * Why a story whose review round routed findings to the polisher needs a
 * human, until drain can run the polisher: each finding by its id and
 * category.
 */
function polishReason(findings: readonly Finding[]): string {
  const each = findings.map(({ id, category }) => `${id} (${category})`);
  const last = each.pop() ?? "";
  const named = each.length === 0 ? last : `${each.join(", ")} and ${last}`;
  const count =
    findings.length === 1 ? "1 finding" : `${findings.length} findings`;
  return `its review round routed ${count} to the polisher, which drain can't run yet: ${named}`;
}
