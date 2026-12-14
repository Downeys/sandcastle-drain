import type { Problem } from "../../types/problem.ts";

/** What draining a feature came to. */
export type DrainFeatureResult =
  | {
      readonly kind: "planned";
      readonly feature: { readonly slug: string; readonly title: string };
      /** The ready stories, in drain order. */
      readonly stories: readonly {
        readonly id: string;
        readonly title: string;
      }[];
    }
  | { readonly kind: "invalid"; readonly problems: readonly Problem[] };
