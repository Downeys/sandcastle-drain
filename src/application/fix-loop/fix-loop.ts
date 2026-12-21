import { agentCallProblem } from "../../domain/agents/agent-call-outcome/agent-call-problem.ts";
import { afterFullChecks } from "../../domain/checks/after-full-checks/after-full-checks.ts";
import { FIXER_RUNS } from "../../domain/checks/after-full-checks/constants/fixer-runs.ts";
import type { Check } from "../../domain/checks/check/check.ts";
import type { CheckRun } from "../../domain/checks/check-run/check-run.ts";
import type { FailureFingerprint } from "../../domain/checks/failure-fingerprint/failure-fingerprint.ts";
import { failureFingerprintOf } from "../../domain/checks/failure-fingerprint/failure-fingerprint-of.ts";
import type { StepSettings } from "../../domain/agents/step-settings/step-settings.ts";
import type { StoryOrFeature } from "../contracts/agent-runner/types/story-or-feature.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";
import type { DrainFeatureEvent } from "../drain-feature/types/drain-feature-event.ts";
import type { StoryRunState } from "../story-run-state/story-run-state.ts";
import { headingOf } from "../utils/heading-of.ts";
import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";

/**
 * The fix loop (GLOSSARY.md, ADR 0004): runs every full check, in order, in
 * the story's sandbox or the feature review's, then the fixer while any
 * fails, until they pass, their failure fingerprint repeats the round
 * before's, or the fixer has run `FIXER_RUNS` times. A fixer call that fails,
 * ends early or ends out of step stops the loop, and no check runs after it.
 *
 * The fixer's first call starts a session, and each later round's resumes
 * the call before it, or starts afresh if that call reported none. Each
 * check run and agent call is reported as it ends, and each round of checks
 * and each fixer call is saved as a step.
 *
 * Gives back the last round's runs once every check passes, or why the
 * story needs a human.
 */
export async function fixLoop(
  sandbox: StorySandbox,
  {
    work,
    fullChecks,
    settings,
    state,
    onEvent,
  }: {
    /** The story the fixer works on, or the feature in the feature review. */
    readonly work: StoryOrFeature;
    readonly fullChecks: readonly Check[];
    /** The fixer's step settings. */
    readonly settings: StepSettings;
    /** Where each step it completes is saved. */
    readonly state: Pick<StoryRunState, "completed">;
    readonly onEvent: (event: DrainFeatureEvent) => void;
  },
): Promise<
  { readonly kind: "green"; readonly latest: readonly CheckRun[] } | NeedsHuman
> {
  const heading = headingOf(work);
  let previous: FailureFingerprint | undefined;
  let session: string | undefined;
  for (let round = 0; ; round += 1) {
    const runs: CheckRun[] = [];
    for (const check of fullChecks) {
      const run = await sandbox.checks.runCheck(check, "full");
      onEvent({ kind: "check-run-ended", story: heading, run });
      runs.push(run);
    }
    const latest = failureFingerprintOf(runs);
    await state.completed({
      step: "full-checks",
      round,
      checks: runs.map(({ check, outcome }) => ({
        check: check.name,
        outcome,
      })),
      ...(latest === undefined ? {} : { fingerprint: latest }),
    });
    const next = afterFullChecks({
      fixerRuns: round,
      ...(previous === undefined ? {} : { previous }),
      ...(latest === undefined ? {} : { latest }),
    });
    switch (next.kind) {
      case "green":
        return { kind: "green", latest: runs };
      case "needs-human":
        return next;
      case "fix":
        break;
      default:
        throw new Error(
          `A fix loop's next move of an unknown kind: ${JSON.stringify(next satisfies never)}`,
        );
    }

    const failing = runs.filter(({ outcome }) => outcome.kind === "failed");
    const fixerRound = round + 1;
    onEvent({
      kind: "step-started",
      story: heading,
      step: "fixer",
      settings,
      run: { number: fixerRound, of: FIXER_RUNS },
    });
    const call =
      session === undefined
        ? await sandbox.runFixer({ ...work, fullChecks, failing }, settings)
        : await sandbox.resumeFixer({ session, failing }, settings);
    onEvent({
      kind: "agent-call-ended",
      story: heading,
      step: "fixer",
      settings,
      call,
    });
    onEvent({
      kind: "step-ended",
      story: heading,
      step: "fixer",
      call: call.outcome,
    });
    await state.completed({
      step: "fixer",
      round: fixerRound,
      outcome: call.outcome,
      ...(call.session === undefined ? {} : { session: call.session }),
    });
    const problem = agentCallProblem("fixer", call.outcome);
    if (problem !== undefined) return { kind: "needs-human", reason: problem };
    previous = latest;
    session = call.session;
  }
}
