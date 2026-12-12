import type { Story } from "../../domain/story.js";

export type AgentCallResult =
  | { kind: "finished" }
  | { kind: "failed"; reason: string };

export interface AgentRunner {
  run(story: Story): Promise<AgentCallResult>;
}
