import type { EVIDENCE_SOURCES } from "../constants/evidence-sources.ts";

/** What a finding cites to prove it (GLOSSARY.md). */
export type Evidence = {
  readonly source: (typeof EVIDENCE_SOURCES)[number];
  /** The text it quotes, word for word. */
  readonly quote: string;
};
