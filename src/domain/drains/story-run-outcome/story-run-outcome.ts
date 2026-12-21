import type { NeedsHuman } from "../needs-human/needs-human.ts";

/** How a story run ended (GLOSSARY.md). */
export type StoryRunOutcome =
  | {
      readonly kind: "drained";
      /** The implementer's summary of the story. */
      readonly summary: string;
      /** The subject the implementer proposes for the story's squash commit. */
      readonly subject?: string;
    }
  | NeedsHuman;
