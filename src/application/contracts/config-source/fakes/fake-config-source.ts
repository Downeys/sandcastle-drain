import { DEFAULT_STEPS } from "../../../../domain/config/constants/default-steps.ts";
import type { ConfigSource } from "../config-source.ts";
import type { ConfigRead } from "../types/config-read.ts";

/**
 * A config source that gives back what it was made with: unless told
 * otherwise, every step's defaults, no setup and no fast check, and one full
 * check, `tests`, which runs `npm test`.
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
        steps: DEFAULT_STEPS,
      },
    },
  ) {
    this.#read = read;
  }

  readonly read = async (): Promise<ConfigRead> => this.#read;
}
