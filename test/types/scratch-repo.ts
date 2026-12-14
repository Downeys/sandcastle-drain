/** A target repo in a temp folder. */
export type ScratchRepo = {
  readonly path: string;
  /** Runs git in the repo and returns its trimmed output. Throws if git fails. */
  git(...args: string[]): Promise<string>;
};
