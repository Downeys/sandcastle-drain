import type { SubscriptionLimit } from "./subscription-limit.ts";
import type { LimitReport } from "./types/limit-report.ts";

/**
 * The subscription limit an agent call reached, from the latest
 * `rate_limit_event` in its stream (ADR 0004):
 *
 * 1. a window the event says is rejected, or of several, the one that resets
 *    last
 * 2. otherwise, the window the event is about, with the event's reset
 * 3. otherwise none, since nothing says when to retry
 *
 * A wrong guess corrects itself: the retry hits the limit again, and its own
 * event names the window.
 */
export function subscriptionLimitOf(
  report: LimitReport | undefined,
): SubscriptionLimit | undefined {
  if (report === undefined) return undefined;
  const rejected = report.windows
    .filter((window) => window.status === "rejected")
    .flatMap(({ name, resetsAt }) =>
      resetsAt === undefined ? [] : [{ name, resetsAt }],
    )
    .toSorted((a, b) => b.resetsAt - a.resetsAt)[0];
  if (rejected !== undefined) return limit(rejected.name, rejected.resetsAt);
  if (report.window !== undefined && report.resetsAt !== undefined) {
    return limit(report.window, report.resetsAt);
  }
  return undefined;
}

/** Claude Code's window name with hyphens, and its reset in ISO 8601. */
function limit(window: string, resetsAt: number): SubscriptionLimit {
  return {
    window: window.replaceAll("_", "-"),
    resetsAt: new Date(resetsAt * 1000).toISOString(),
  };
}
