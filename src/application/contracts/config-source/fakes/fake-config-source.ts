import { DEFAULT_STEPS } from "../../../../domain/work/config/constants/default-steps.ts";
import { LENSES } from "../../../../domain/agents/lens/constants/lenses.ts";
import type { ConfigSource } from "../config-source.ts";
import type { ConfigRead } from "../types/config-read.ts";

/**
 * A config source that gives back what it was made with: unless told
 * otherwise, every step's defaults, no setup and no fast check, one full
 * check, `tests`, which runs `npm test`, every lens and no UI globs.
 */
export class FakeConfigSource implements ConfigSource {
  readonly #read: ConfigRead;

  constructor(
    read: ConfigRead = {
      kind: "read",
      config: {
        checks: {
          fast: [],
          full: [{ name: "tests", command: "npm test" }],
        },
        lenses: LENSES,
        uiFiles: [],
        steps: DEFAULT_STEPS,
      },
    },
  ) {
    this.#read = read;
  }

  readonly read = async (): Promise<ConfigRead> => this.#read;
}
