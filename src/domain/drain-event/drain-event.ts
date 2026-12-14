import type { AgentCallOutcome } from "../agent-call-outcome/agent-call-outcome.ts";
import type { ResultProblem } from "../agent-call-outcome/types/result-problem.ts";
import type { ImplementerResult } from "../implementer-result/implementer-result.ts";
import type { StoryRunOutcome } from "../story-run-outcome/story-run-outcome.ts";
import type { Step } from "./types/step.ts";

type StoryHeading = { readonly id: string; readonly title: string };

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
      readonly kind: "story-run-started";
      readonly story: StoryHeading;
      readonly storyBranch: string;
    }
  | {
      readonly kind: "step-started";
      readonly story: StoryHeading;
      readonly step: Step;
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
      readonly kind: "step-ended";
      readonly story: StoryHeading;
      readonly step: Step;
      /** The step's last agent call, with the commits of all its calls. */
      readonly call: AgentCallOutcome<ImplementerResult>;
    }
  | {
      readonly kind: "story-run-ended";
      readonly story: StoryHeading;
      readonly storyBranch: string;
      readonly outcome: StoryRunOutcome;
    };
