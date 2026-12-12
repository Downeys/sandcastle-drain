import type { Finding } from "../finding.js";

export type Route = "polisher" | "person" | "dropped";

export function triage(finding: Finding): Route {
  return finding.category === "defect" ? "polisher" : "person";
}
