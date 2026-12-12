import { Command } from "commander";
import type { runStory } from "../application/run-story.js";
import { renderEvent } from "./render-events.js";

export function buildCli(run: typeof runStory): Command {
  return new Command("drain").action(() => {
    console.log(renderEvent({ kind: "step-started", step: String(run.name) }));
  });
}
