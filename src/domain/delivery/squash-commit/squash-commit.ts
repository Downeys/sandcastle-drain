/**
 * A commit in which drain lands work on a feature branch (GLOSSARY.md,
 * ADR 0006): a drained story's, or the feature review's polish.
 */
export type SquashCommit =
  | {
      readonly kind: "story";
      /** The id of the story whose work it holds. */
      readonly story: string;
      /** Its message's subject, one line. */
      readonly subject: string;
      /** Its message's body: the implementer's summary of the story. */
      readonly summary: string;
    }
  | {
      readonly kind: "feature-review";
      /** The slug of the feature whose review's polish it holds. */
      readonly feature: string;
      /** Its message's subject, one line. */
      readonly subject: string;
      /**
       * Its message's body: a line for each finding the polisher fixed, or
       * `""` when it fixed none.
       */
      readonly summary: string;
    };
