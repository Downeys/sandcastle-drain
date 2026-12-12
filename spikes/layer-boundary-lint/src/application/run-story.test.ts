import { describe, expect, it } from "vitest";
import { AcceptanceCriteria } from "../domain/acceptance-criteria.js";
import { Story } from "../domain/story.js";
import { FakeAgentRunner } from "./ports/fakes/fake-agent-runner.js";
import { runStory } from "./run-story.js";

describe("runStory", () => {
  it("runs the implementer", async () => {
    const runner = new FakeAgentRunner();
    await runStory(new Story("a", new AcceptanceCriteria([])), runner, () => {});
    expect(runner.stories).toHaveLength(1);
  });
});
