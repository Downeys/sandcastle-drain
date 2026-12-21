/**
 * Where a story run, a step of it or the feature review stopped because it
 * needs a person's decision (GLOSSARY.md: Needs human), and why, in words
 * for that person.
 */
export type NeedsHuman = {
  readonly kind: "needs-human";
  readonly reason: string;
};
