import type { DISPOSITION_OUTCOMES } from "./constants/disposition-outcomes.ts";

/**
 * The polisher's answer to a finding routed to it (GLOSSARY.md, ADR 0005):
 * fixed, or declined with a reason.
 */
export type Disposition = {
  /** The id of the finding it answers, such as `security-2`. */
  readonly findingId: string;
  readonly outcome: (typeof DISPOSITION_OUTCOMES)[number];
  /** How the polisher fixed it, or why it declined to. */
  readonly reason: string;
};
