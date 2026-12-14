/**
 * The commit in which a drained story's work lands on its feature branch
 * (GLOSSARY.md, ADR 0006).
 */
export type SquashCommit = {
  /** The id of the story whose work it holds. */
  readonly story: string;
  /** Its message's subject, one line. */
  readonly subject: string;
  /** Its message's body: the implementer's summary of the story. */
  readonly summary: string;
};
