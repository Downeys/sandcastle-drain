/**
 * What a limit retry (GLOSSARY.md) resumes, once the subscription limit has
 * reset.
 */
export type LimitRetry = {
  readonly kind: "limit-retry";
  /** The session of the agent call that the subscription limit stopped. */
  readonly session: string;
};
