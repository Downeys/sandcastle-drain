import type { ScriptedReset } from "./scripted-reset.ts";

export type RateLimitWindow = {
  /** How much of the window is used, from 0 to 1. */
  readonly utilization: number;
  readonly resetsAt: ScriptedReset;
  readonly status: "allowed" | "allowed_warning" | "rejected";
};
