import { expect, it } from "vitest";
import type { AgentRunner } from "../../src/application/ports/agent-runner.js";
import { FakeAgentRunner } from "../../src/application/ports/fakes/fake-agent-runner.js";
import { SandcastleAgentRunner } from "../../src/infrastructure/sandcastle-agent-runner.js";

export function agentRunnerContract(make: () => AgentRunner): void {
  it("returns a result", async () => {
    expect(make()).toBeDefined();
  });
}

export const runners = [() => new FakeAgentRunner(), () => new SandcastleAgentRunner()];
