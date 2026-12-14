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
    }
  | { readonly kind: "invalid"; readonly problems: readonly Problem[] };
