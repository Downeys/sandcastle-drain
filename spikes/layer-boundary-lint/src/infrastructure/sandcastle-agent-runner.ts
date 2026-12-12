import { z } from "zod";
import type { AgentCallResult, AgentRunner } from "../application/ports/agent-runner.js";
import type { Story } from "../domain/story.js";

const resultSchema = z.object({ kind: z.literal("finished") });

export class SandcastleAgentRunner implements AgentRunner {
  async run(_story: Story): Promise<AgentCallResult> {
    return resultSchema.parse({ kind: "finished" });
  }
}
