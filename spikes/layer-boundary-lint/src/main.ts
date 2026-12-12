import { runStory } from "./application/run-story.js";
import { AcceptanceCriteria } from "./domain/acceptance-criteria.js";
import { Story } from "./domain/story.js";
import { SandcastleAgentRunner } from "./infrastructure/sandcastle-agent-runner.js";
import { buildCli } from "./presentation/cli.js";
import { renderEvent } from "./presentation/render-events.js";

export async function main(): Promise<void> {
  buildCli(runStory);
  const story = new Story("example", new AcceptanceCriteria([]));
  await runStory(story, new SandcastleAgentRunner(), (event) => console.log(renderEvent(event)));
}
