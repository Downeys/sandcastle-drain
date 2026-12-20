import type { FakeAgentRunner } from "../contracts/agent-runner/fakes/fake-agent-runner.ts";

/** A fake agent runner's call by its kind, and a check run by its tier and check. */
export function callName(call: FakeAgentRunner["calls"][number]): string {
  return call.kind === "check-ran"
    ? `${call.tier} ${call.check.name}`
    : call.kind;
}
