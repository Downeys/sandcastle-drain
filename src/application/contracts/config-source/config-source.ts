import type { ConfigRead } from "./types/config-read.ts";

/** drain's config for the target repo (GLOSSARY.md, ADR 0001, ADR 0004). */
export type ConfigSource = {
  /** The config, with the defaults for whatever it doesn't set, or every problem with it. */
  readonly read: () => Promise<ConfigRead>;
};
