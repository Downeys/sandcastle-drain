export type ScriptedCommit = {
  readonly message: string;
  /** The files the commit writes, by POSIX path relative to the working folder. */
  readonly files: Readonly<Record<string, string>>;
};
