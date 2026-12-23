/**
 * How long after the subscription limit resets a limit retry starts, so a
 * host clock a little ahead of Anthropic's doesn't start it too soon.
 */
export const LIMIT_RESET_MARGIN_MS = 10_000;
