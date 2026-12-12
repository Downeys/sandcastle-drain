import type { Story } from "../../../domain/story.js";
import type { AgentCallResult, AgentRunner } from "../agent-runner.js";

export class FakeAgentRunner implements AgentRunner {
  readonly stories: Story[] = [];

  async run(story: Story): Promise<AgentCallResult> {
    this.stories.push(story);
    return { kind: "finished" };
  }
}
