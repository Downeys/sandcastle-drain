import type { AgentCall } from "../agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../implementer-result/implementer-result.ts";
import type { StepSettings } from "../step-settings/step-settings.ts";
import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";
import type { StoryStatus } from "../story/types/story-status.ts";
import type { SkipReason } from "./types/skip-reason.ts";
import type { Step } from "../types/step.ts";
import type { StoryHeading } from "./types/story-heading.ts";

/**
 * What happened in a drain, as it happens (ADR 0002). Subscribers such as the
 * progress display get each event as plain data, and the drain doesn't wait
 * on them.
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
      readonly kind: "step-started";
      readonly story: StoryHeading;
      readonly step: Step;
      /** What every agent call of the step runs with. */
      readonly settings: StepSettings;
    }
  | {
      /** A result retry (GLOSSARY.md) of the step's starts. */
      readonly kind: "result-retry-started";
      readonly story: StoryHeading;
      readonly step: Step;
      /** Which of the step's retries this is, counting from 1. */
      readonly retry: number;
      /** How many retries a step gets. */
      readonly retries: number;
      /** What was wrong with the result before it. */
      readonly problem: ResultProblem;
    }
  | {
      /**
       * One of the step's agent calls ended, a result retry included, with
       * what it took (ADR 0008).
       */
      readonly kind: "agent-call-ended";
      readonly story: StoryHeading;
      readonly step: Step;
      /** What the call ran with. */
      readonly settings: StepSettings;
      readonly call: AgentCall<ImplementerResult>;
    }
  | {
      /** The ledger didn't take an agent call's line, and the drain carries on. */
      readonly kind: "ledger-not-written";
      readonly story: StoryHeading;
      readonly step: Step;
      readonly reason: string;
    }
  | {
      readonly kind: "step-ended";
      readonly story: StoryHeading;
      readonly step: Step;
      /** The step's last agent call, with the commits of all its calls. */
      readonly call: AgentCallOutcome<ImplementerResult>;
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
    };
