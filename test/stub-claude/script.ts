/** The agent calls a test expects, which the stub `claude` replays. */
export type Script = {
  readonly calls: readonly ScriptedCall[];
};

/**
 * One agent call the stub answers. A call is answered by the one scripted call
 * whose text its prompt contains, and whose `matchesBefore` is the number of
 * earlier calls whose prompts contain that text too. A call that none, or
 * several, answer fails.
 *
 * Calls that run in parallel must differ by text. Otherwise which of them
 * comes first depends on timing.
 */
export type ScriptedCall = {
  /** Text that the prompt of the call this answers contains. */
  readonly promptContains: string;
  /** How many earlier calls' prompts contain the same text. Defaults to 0. */
  readonly matchesBefore?: number;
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
