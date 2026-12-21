import { expect, test } from "vitest";
import { stepName } from "./step-name.ts";
import type { AgentStep } from "./agent-step.ts";

test.each<[AgentStep, string]>([
  ["implementer", "implementer"],
  ["fixer", "fixer"],
  ["polisher", "polisher"],
  ["completeness", "completeness lens"],
  ["ui-ux", "ui-ux lens"],
])("a sentence names the %s step %j", (step, name) => {
  expect(stepName(step)).toBe(name);
});
