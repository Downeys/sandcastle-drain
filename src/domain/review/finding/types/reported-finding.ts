import type { Finding } from "../finding.ts";

/**
 * A finding as its lens reports it, before drain gives it its id and the
 * lens's name.
 */
export type ReportedFinding = Omit<Finding, "id" | "lens">;
