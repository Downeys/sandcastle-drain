/**
 * The lenses that review a story under the fake config's defaults: all but
 * UI/UX, which has no UI globs.
 */
export const QUIET_LENSES = [
  "completeness",
  "conventions",
  "security",
] as const;
