import type { StorySandbox } from "../types/story-sandbox.ts";
import { FakeAgentRunner } from "./fake-agent-runner.ts";

/** What a sandbox that opens does, as the fake agent runner takes it. */
type ScriptedSandbox = Omit<
  Extract<
    ConstructorParameters<typeof FakeAgentRunner>[0][string],
    { kind: "opens" }
  >,
  "kind"
>;

/**
 * A story's sandbox, opened on a fake agent runner that replays this script,
 * for a test of one step. Its agent calls and check runs are named and
 * numbered for the story's id, as the fake agent runner names them. The
 * runner records each call, the sandbox's opening first.
 */
export async function fakeStorySandbox(
  script: ScriptedSandbox,
  story: { readonly id: string; readonly branch: string },
): Promise<{
  readonly sandbox: StorySandbox;
  readonly runner: FakeAgentRunner;
}> {
  const runner = new FakeAgentRunner({
    [story.id]: { kind: "opens", ...script },
  });
  const opening = await runner.openSandbox(story);
  if (opening.kind !== "opened") {
    throw new Error(`The fake sandbox of ${story.id} didn't open.`);
  }
  return { sandbox: opening.sandbox, runner };
}
