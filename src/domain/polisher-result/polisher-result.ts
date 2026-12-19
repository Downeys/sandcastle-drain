import type { Disposition } from "../disposition/disposition.ts";

/** The polisher's structured result (GLOSSARY.md, ADR 0005). */
export type PolisherResult = {
  /** One disposition for each finding routed to it. */
  readonly dispositions: readonly Disposition[];
};
