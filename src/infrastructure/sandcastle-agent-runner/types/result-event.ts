/** What drain reads from an agent call's `result` event (ADR 0004). */
export type ResultEvent = {
  /** Why the call ended, such as `completed` or `max_turns`. */
  readonly terminalReason?: string;
  readonly isError: boolean;
  /** The event's `result`: the agent's last text, or why it stopped. */
  readonly text?: string;
};
