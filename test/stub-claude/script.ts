/** The agent calls a test expects, which the stub `claude` replays. */
export type Script = {
  readonly calls: readonly ScriptedCall[];
};

/** One agent call the stub answers. */
export type ScriptedCall = {
  /** Text that the prompt of the call this answers contains. */
  readonly promptContains: string;
  /** The session id the call reports. Defaults to a new id, and `--resume` wins over both. */
  readonly sessionId?: string;
  /** The commits the call makes in its working folder, in order. */
  readonly commits?: readonly ScriptedCommit[];
  /** Fields of the call's `result` event, in Claude Code's names, over the defaults. */
  readonly result?: ResultFields;
};

export type ScriptedCommit = {
  readonly message: string;
  /** The files the commit writes, by POSIX path relative to the working folder. */
  readonly files: Readonly<Record<string, string>>;
};

/** The fields of Claude Code's `result` event that a script can set. */
export type ResultFields = {
  /** The agent's final text. Defaults to the last assistant text. */
  readonly result?: string;
};
