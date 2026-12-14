import { DEFAULT_CONFIG } from "../../../../domain/config/constants/default-config.ts";
import type { ConfigSource } from "../config-source.ts";
import type { ConfigRead } from "../types/config-read.ts";

/** A config source that gives back what it was made with: the defaults, unless told otherwise. */
export class FakeConfigSource implements ConfigSource {
  readonly #read: ConfigRead;

  constructor(read: ConfigRead = { kind: "read", config: DEFAULT_CONFIG }) {
    this.#read = read;
  }

  readonly read = async (): Promise<ConfigRead> => this.#read;
}
