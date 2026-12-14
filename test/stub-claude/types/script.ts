import type { ScriptedCall } from "./scripted-call.ts";

/** The agent calls a test expects, which the stub `claude` replays. */
export type Script = {
  readonly calls: readonly ScriptedCall[];
};
