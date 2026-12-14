/** What the stub knows about the agent call it is answering. */
export type CallContext = {
  readonly sessionId: string;
  /** The `--model` the call was given. */
  readonly model: string;
  /** The call's working folder. */
  readonly cwd: string;
};
