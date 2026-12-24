import { expect, test } from "vitest";
import type { AgentCallOutcome } from "./agent-call-outcome.ts";
import { agentCallProblem } from "./agent-call-problem.ts";

test.each<[string, AgentCallOutcome<null>, string]>([
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1: Interrupted." },
    "the fixer's agent call failed: claude-code exited with code 1: Interrupted.",
  ],
  [
    "reached its turn limit",
    { kind: "ended-early", terminalReason: "max_turns" },
    "the fixer's agent call ended early (max_turns): it reached its maxTurns limit",
  ],
  [
    "ended early for a reason drain doesn't know, with the result event's text",
    {
      kind: "ended-early",
      terminalReason: "prompt_too_long",
      detail: "Prompt is too long.",
    },
    "the fixer's agent call ended early (prompt_too_long): Prompt is too long.",
  ],
  [
    "left the host out of step",
    {
      kind: "out-of-step",
      reason: "the sandbox's branch is gone from the host",
    },
    "the fixer's work isn't all on the host: the sandbox's branch is gone from the host",
  ],
  [
    "hit the subscription limit",
    {
      kind: "rate-limited",
      limit: { window: "five-hour", resetsAt: "2026-12-13T05:10:00.000Z" },
      commits: 1,
      session: "fixer-session-ledger",
    },
    "the fixer's agent call hit the subscription limit",
  ],
])(
  "a fixer's agent call that %s is a problem, in the implementer's words for the fixer",
  (_, outcome, problem) => {
    expect(agentCallProblem("fixer", outcome)).toBe(problem);
  },
);

test.each<[string, AgentCallOutcome<null>]>([
  ["returned with a commit", { kind: "returned", result: null, commits: 1 }],
  ["returned with none", { kind: "returned", result: null, commits: 0 }],
])("a fixer's agent call that %s is no problem", (_, outcome) => {
  expect(agentCallProblem("fixer", outcome)).toBe(undefined);
});

test.each<[string, AgentCallOutcome<null>, string]>([
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1: Interrupted." },
    "the polisher's agent call failed: claude-code exited with code 1: Interrupted.",
  ],
  [
    "left the host out of step",
    {
      kind: "out-of-step",
      reason: "the sandbox's branch is gone from the host",
    },
    "the polisher's work isn't all on the host: the sandbox's branch is gone from the host",
  ],
])(
  "a polisher's agent call that %s is a problem, in the implementer's words for the polisher",
  (_, outcome, problem) => {
    expect(agentCallProblem("polisher", outcome)).toBe(problem);
  },
);

test.each<[string, AgentCallOutcome<null>, string]>([
  [
    "failed",
    { kind: "failed", reason: "claude-code exited with code 1: Interrupted." },
    "the security lens's agent call failed: claude-code exited with code 1: Interrupted.",
  ],
  [
    "reached its budget",
    { kind: "ended-early", terminalReason: "budget_exhausted" },
    "the security lens's agent call ended early (budget_exhausted): it reached its maxBudgetUsd limit",
  ],
  [
    "left its branch out of step",
    { kind: "out-of-step", reason: "its run brought 1 commit to the story" },
    "the security lens left its branch out of step: its run brought 1 commit to the story",
  ],
  [
    "hit the subscription limit, with no reset time",
    { kind: "rate-limited", commits: 0 },
    "the security lens's agent call hit the subscription limit",
  ],
])(
  "a lens's agent call that %s is a problem, named for the lens",
  (_, outcome, problem) => {
    expect(agentCallProblem("security", outcome)).toBe(problem);
  },
);

test("names the UI/UX lens by its name in the config", () => {
  expect(agentCallProblem("ui-ux", { kind: "failed", reason: "exit 1" })).toBe(
    "the ui-ux lens's agent call failed: exit 1",
  );
});
