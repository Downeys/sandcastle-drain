/** One run of the stub `claude`, as it recorded it. */
export type Invocation = {
  /** The arguments the stub was given, without its own folder. */
  readonly args: readonly string[];
  /** The prompt it read from stdin. */
  readonly prompt: string;
  /** Its working folder. */
  readonly cwd: string;
  /** Its whole environment. */
  readonly env: Readonly<Record<string, string>>;
};
