import type { Disposition } from "../../review/disposition/disposition.ts";

/** The polisher's structured result (GLOSSARY.md, ADR 0005). */
export type PolisherResult = {
  /** One disposition for each finding routed to it. */
  readonly dispositions: readonly Disposition[];
  /**
   * The one-line subject it proposes for the commit that lands its fixes, if
   * it proposes one. Only the feature review's squash commit uses it.
   */
  readonly subject?: string;
};
