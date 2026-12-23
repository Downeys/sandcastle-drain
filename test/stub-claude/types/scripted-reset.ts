/**
 * When a subscription limit window resets: Unix seconds, or seconds after
 * the stub prints the event, for a reset that a test's drain must wait for.
 * A script fixed when it's written can't hold one a moment away, since
 * opening a sandbox takes seconds.
 */
export type ScriptedReset = number | { readonly secondsFromNow: number };
