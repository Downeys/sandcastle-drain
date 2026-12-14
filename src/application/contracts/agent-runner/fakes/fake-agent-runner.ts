import type { AgentCallOutcome } from "../../../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../domain/implementer-result/implementer-result.ts";
import type { AgentRunner } from "../agent-runner.ts";
import type { ImplementerInput } from "../types/implementer-input.ts";
import type { SandboxOpening } from "../types/sandbox-opening.ts";

/**
 * What happens to one story: its sandbox doesn't open, or it opens and its
 * implementer returns an outcome or throws an error.
 */
type ScriptedStory =
  | { readonly kind: "unavailable"; readonly reason: string }
  | {
      readonly kind: "opens";
      readonly implementer: AgentCallOutcome<ImplementerResult> | Error;
      /**
       * Runs while the implementer works, before it ends, as a person's work
       * on the host might.
       */
      readonly whileRunning?: () => void;
    };

/** One thing a test can see the fake do, in the order it happened. */
type FakeAgentRunnerCall =
  | { readonly kind: "opened"; readonly story: string; readonly branch: string }
  | {
      readonly kind: "implemented";
      readonly story: string;
      readonly input: ImplementerInput;
    }
  | { readonly kind: "closed"; readonly story: string };

/** An agent runner that replays a script, by story id, and records its calls. */
export class FakeAgentRunner implements AgentRunner {
  readonly #script: Readonly<Record<string, ScriptedStory>>;
  readonly #calls: FakeAgentRunnerCall[] = [];

  constructor(script: Readonly<Record<string, ScriptedStory>>) {
    this.#script = script;
  }

  /** Every sandbox opened, implementer run and sandbox closed, in order. */
  get calls(): readonly FakeAgentRunnerCall[] {
    return this.#calls;
  }

  readonly openSandbox = async (story: {
    readonly id: string;
    readonly branch: string;
  }): Promise<SandboxOpening> => {
    const scripted = this.#script[story.id];
    if (scripted === undefined) {
      throw new Error(`The fake agent runner has no script for ${story.id}.`);
    }
    if (scripted.kind === "unavailable") {
      return { kind: "unavailable", reason: scripted.reason };
    }
    this.#calls.push({ kind: "opened", story: story.id, branch: story.branch });
    return {
      kind: "opened",
      sandbox: {
        runImplementer: async (input) => {
          this.#calls.push({ kind: "implemented", story: story.id, input });
          scripted.whileRunning?.();
          if (scripted.implementer instanceof Error) throw scripted.implementer;
          return scripted.implementer;
        },
        close: async () => {
          this.#calls.push({ kind: "closed", story: story.id });
        },
      },
    };
  };
}
