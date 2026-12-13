/** The agent calls a test expects, which the stub `claude` replays. */
export type Script = {
  readonly calls: readonly ScriptedCall[];
};

/** One agent call the stub answers. */
export type ScriptedCall = {
  /** Text that the prompt of the call this answers contains. */
  readonly promptContains: string;
};
