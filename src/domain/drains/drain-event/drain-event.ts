import type { AgentCall } from "../../agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { CheckRun } from "../../checks/check-run/check-run.ts";
import type { FeatureReviewOutcome } from "../../review/feature-review-outcome/feature-review-outcome.ts";
import type { ResultProblem } from "../../agents/agent-call-outcome/types/result-problem.ts";
import type { Finding } from "../../review/finding/finding.ts";
import type { ImplementerResult } from "../../agents/implementer-result/implementer-result.ts";
import type { Lens } from "../../agents/lens/lens.ts";
import type { LensResult } from "../../agents/lens-result/lens-result.ts";
import type { NotApplicableLens } from "../../agents/lens/types/not-applicable-lens.ts";
import type { PolisherResult } from "../../agents/polisher-result/polisher-result.ts";
import type { SetupRun } from "../../checks/setup-run/setup-run.ts";
import type { StepSettings } from "../../agents/step-settings/step-settings.ts";
import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";
import type { StoryStatus } from "../../work/story/types/story-status.ts";
import type { TriagedFindings } from "../../review/triage/types/triaged-findings.ts";
import type { SkipReason } from "./types/skip-reason.ts";
import type { AgentStep } from "../../agents/agent-step/agent-step.ts";
import type { StoryHeading } from "../../work/story/types/story-heading.ts";
import type { SubscriptionLimit } from "../../agents/subscription-limit/subscription-limit.ts";

/**
 * What happened in a drain, as it happens (ADR 0002). Subscribers such as the
 * progress display get each event as plain data, and the drain doesn't wait
 * on them.
 *
 * An event of a step, a setup or check run, or a review round names the
 * story whose run it's in, or has `null` for the feature review's.
 */
export type DrainEvent =
  | {
      readonly kind: "drain-started";
      readonly feature: { readonly slug: string; readonly title: string };
      readonly featureBranch: string;
      /** The branch the feature branch was cut from, if this drain cut it. */
      readonly featureBranchCutFrom?: string;
      /**
       * The branch this drain merged into the feature branch, and how, if the
       * feature branch existed and didn't hold it yet.
       */
      readonly featureBranchMerged?: {
        readonly from: string;
        readonly by: "merge-commit" | "fast-forward";
      };
      /** The ready stories, in drain order. */
      readonly stories: readonly StoryHeading[];
    }
  | {
      /** A ready story this drain won't start. */
      readonly kind: "story-skipped";
      readonly story: StoryHeading;
      readonly reason: SkipReason;
    }
  | {
      readonly kind: "story-run-started";
      readonly story: StoryHeading;
      readonly storyBranch: string;
    }
  | {
      /**
       * A story set back to ready had a story branch from an earlier story
       * run, which is kept under another name, so this one starts fresh.
       */
      readonly kind: "earlier-attempt-kept";
      readonly story: StoryHeading;
      readonly storyBranch: string;
      /** The earlier story branch's new name. */
      readonly keptAs: string;
    }
  | {
      /** The target repo's setup ran in the story's sandbox. */
      readonly kind: "setup-ended";
      readonly story: StoryHeading | null;
      readonly run: SetupRun;
    }
  | {
      /** One check run (GLOSSARY.md) in the story's sandbox ended. */
      readonly kind: "check-run-ended";
      readonly story: StoryHeading | null;
      readonly run: CheckRun;
    }
  | {
      readonly kind: "step-started";
      readonly story: StoryHeading | null;
      readonly step: AgentStep;
      /** What every agent call of the step runs with. */
      readonly settings: StepSettings;
      /**
       * Which of the fix loop's fixer runs this is, counting from 1, and how
       * many it allows. Only the fixer's step has one.
       */
      readonly run?: { readonly number: number; readonly of: number };
    }
  | {
      /** A result retry (GLOSSARY.md) of the step's starts. */
      readonly kind: "result-retry-started";
      readonly story: StoryHeading | null;
      readonly step: AgentStep;
      /** Which of the step's retries this is, counting from 1. */
      readonly retry: number;
      /** How many retries a step gets. */
      readonly retries: number;
      /** What was wrong with the result before it. */
      readonly problem: ResultProblem;
    }
  | {
      /**
       * An agent call of the step hit the subscription limit (GLOSSARY.md),
       * and the drain waits for it to reset before the call's limit retry.
       */
      readonly kind: "limit-wait-started";
      readonly story: StoryHeading | null;
      readonly step: AgentStep;
      /** The limit that ran out. */
      readonly limit: SubscriptionLimit;
      /** When the wait ends, in ISO 8601 UTC: a margin after the reset. */
      readonly until: string;
      /** How long the wait lasts, from when it starts. */
      readonly waitMs: number;
    }
  | {
      /** The subscription limit has reset, and the step's limit retry starts. */
      readonly kind: "limit-retry-started";
      readonly story: StoryHeading | null;
      readonly step: AgentStep;
    }
  | {
      /**
       * One of the step's agent calls ended, a result retry or a limit retry
       * included, with what it took (ADR 0008). Its result, if any, comes
       * with the step's end.
       */
      readonly kind: "agent-call-ended";
      readonly story: StoryHeading | null;
      readonly step: AgentStep;
      /** What the call ran with. */
      readonly settings: StepSettings;
      readonly call: AgentCall<unknown>;
    }
  | {
      /** The ledger didn't take a line, and the drain carries on. */
      readonly kind: "ledger-not-written";
      readonly story: StoryHeading | null;
      /** What the line was about: a step's agent call, or a check's run. */
      readonly about:
        | { readonly kind: "agent-call"; readonly step: AgentStep }
        | { readonly kind: "check-run"; readonly check: string };
      readonly reason: string;
    }
  | {
      readonly kind: "step-ended";
      readonly story: StoryHeading | null;
      readonly step: "implementer";
      /** The step's last agent call, with the commits of all its calls. */
      readonly call: AgentCallOutcome<ImplementerResult>;
    }
  | {
      /**
       * As the implementer's, for one of the fix loop's fixer runs: its
       * fixer call, after any limit retries.
       */
      readonly kind: "step-ended";
      readonly story: StoryHeading | null;
      readonly step: "fixer";
      readonly call: AgentCallOutcome<null>;
    }
  | {
      /** As the implementer's, for a lens's step, after its result retries. */
      readonly kind: "step-ended";
      readonly story: StoryHeading | null;
      readonly step: Lens;
      readonly call: AgentCallOutcome<LensResult>;
    }
  | {
      /** As the implementer's, for the polisher's step. */
      readonly kind: "step-ended";
      readonly story: StoryHeading | null;
      readonly step: "polisher";
      readonly call: AgentCallOutcome<PolisherResult>;
    }
  | {
      /**
       * A review round (GLOSSARY.md) starts, with the lenses that review the
       * story, about to start together.
       */
      readonly kind: "review-round-started";
      readonly story: StoryHeading | null;
      /** Which round this is, counting from 1. */
      readonly round: number;
      /** The lenses that review the story, in the config's order. */
      readonly lenses: readonly Lens[];
      /** The config's other lenses, and why they don't. */
      readonly notApplicable: readonly NotApplicableLens[];
    }
  | {
      /** Every lens of the review round settled, and triage routed their findings. */
      readonly kind: "review-round-ended";
      readonly story: StoryHeading | null;
      readonly round: number;
      /** Where triage routed the round's new findings. */
      readonly triage: TriagedFindings;
      /**
       * The reopened findings (GLOSSARY.md): earlier findings the polisher said
       * it fixed that their lenses report unresolved, in the config's order of
       * lenses. They go to the polisher again, after the triage's.
       */
      readonly reopened: readonly Finding[];
    }
  | {
      /**
       * The tracker didn't move a story whose run ended to the status it
       * ended with, and the drain carries on.
       */
      readonly kind: "status-not-written";
      readonly story: StoryHeading;
      /** The status drain meant to set. */
      readonly status: StoryStatus;
      readonly reason: string;
    }
  | {
      readonly kind: "story-run-ended";
      readonly story: StoryHeading;
      readonly storyBranch: string;
      readonly outcome: StoryRunOutcome;
    }
  | {
      /**
       * The feature review (GLOSSARY.md) starts, after the drain's last
       * story, on its feature review branch, cut from the feature branch.
       */
      readonly kind: "feature-review-started";
      readonly featureReviewBranch: string;
      /**
       * The new name of the feature review branch an earlier drain left, if
       * there was one, kept so this feature review starts fresh.
       */
      readonly keptAs?: string;
    }
  | {
      readonly kind: "feature-review-ended";
      readonly featureReviewBranch: string;
      /** The feature branch, where a polish that landed is. */
      readonly featureBranch: string;
      readonly outcome: FeatureReviewOutcome;
    };
