import type { StoryRunOutcome } from "../../../domain/story-run-outcome/story-run-outcome.ts";
import type { Problem } from "../../types/problem.ts";

type FeatureHeading = { readonly slug: string; readonly title: string };

/** What draining a feature came to. */
export type DrainFeatureResult =
  | { readonly kind: "nothing-ready"; readonly feature: FeatureHeading }
  | {
      /** drain has no sandbox to run the ready stories in. */
      readonly kind: "no-sandbox";
      readonly feature: FeatureHeading;
      /** The ready stories, in drain order. */
      readonly stories: readonly {
        readonly id: string;
        readonly title: string;
      }[];
    }
  | {
      readonly kind: "finished";
      readonly feature: FeatureHeading;
      readonly featureBranch: string;
      /** A story run for each ready story, in drain order. */
      readonly storyRuns: readonly {
        readonly story: { readonly id: string; readonly title: string };
        readonly storyBranch: string;
        readonly outcome: StoryRunOutcome;
      }[];
    }
  | { readonly kind: "invalid"; readonly problems: readonly Problem[] };
