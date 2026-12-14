import type { Invocation } from "./invocation.ts";

/** A stub `claude`, installed in a temp folder, that replays a script. */
export type StubClaude = {
  /** The stub's folder, which holds its script and its invocation log. */
  readonly dir: string;
  /** The folder holding the stub's `claude`. A sandbox puts it first on its PATH. */
  readonly binDir: string;
  /** Every run of the stub so far, in the order they started. */
  invocations(): Promise<Invocation[]>;
};
