/**
 * A move of a story's status that a drain makes: to in progress when its
 * story run starts, and to how it ended, with a drain note, when it ends.
 */
export type StatusUpdate =
  | { readonly from: "ready"; readonly to: "in-progress" }
  | {
      readonly from: "in-progress";
      readonly to: "drained" | "needs-human";
      /** The drain note (GLOSSARY.md) that says why. */
      readonly note: string;
    };
