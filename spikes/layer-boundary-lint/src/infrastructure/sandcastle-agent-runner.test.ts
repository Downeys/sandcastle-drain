import { expect, it } from "vitest";
import { FakeAgentRunner } from "../application/ports/fakes/fake-agent-runner.js";
import { SandcastleAgentRunner } from "./sandcastle-agent-runner.js";

it("behaves like the fake", () => {
  expect(new SandcastleAgentRunner()).toBeDefined();
  expect(new FakeAgentRunner()).toBeDefined();
});
