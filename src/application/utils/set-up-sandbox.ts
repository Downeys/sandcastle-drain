import { setupFailure } from "../../domain/checks/setup-run/setup-failure.ts";
import type { DrainEvent } from "../../domain/drains/drain-event/drain-event.ts";
import type { NeedsHuman } from "../../domain/drains/needs-human/needs-human.ts";
import type { StoryHeading } from "../../domain/work/story/types/story-heading.ts";
import type { StorySandbox } from "../contracts/agent-runner/types/story-sandbox.ts";

/**
 * Runs the target repo's setup (GLOSSARY.md), if the config names one, in a
 * fresh sandbox, and reports it as it ends. Gives back why the story needs a
 * human when it fails.
 */
export async function setUpSandbox(
  sandbox: StorySandbox,
  {
    setup,
    story,
    onEvent,
  }: {
    readonly setup: string | undefined;
    /** The heading of the story whose sandbox it is, or `null` for the feature review's. */
    readonly story: StoryHeading | null;
    readonly onEvent: (event: DrainEvent) => void;
  },
): Promise<{ readonly kind: "set-up" } | NeedsHuman> {
  if (setup === undefined) return { kind: "set-up" };
  const run = await sandbox.checks.runSetup(setup);
  onEvent({ kind: "setup-ended", story, run });
  if (run.outcome.kind === "failed") {
    return {
      kind: "needs-human",
      reason: setupFailure(run.outcome.exitCode, run.output),
    };
  }
  return { kind: "set-up" };
}
