import type { AssessedCriterion } from "./types/assessed-criterion.ts";
import type { ProposedStory } from "./types/proposed-story.ts";

/** The implementer's structured result (GLOSSARY.md, ADR 0004). */
export type ImplementerResult = {
  readonly outcome:
    | { readonly kind: "done" }
    | { readonly kind: "needs-human"; readonly question: string }
    | {
        readonly kind: "split-proposed";
        readonly stories: readonly ProposedStory[];
      };
  /** Each of the story's acceptance criteria, with whether it is met. */
  readonly criteria: readonly AssessedCriterion[];
  readonly summary: string;
  /** A subject for the story's squash commit, in the target repo's conventions. */
  readonly subject?: string;
};
