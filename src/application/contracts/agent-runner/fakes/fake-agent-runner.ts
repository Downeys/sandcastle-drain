import type { AgentCall } from "../../../../domain/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../../../domain/agent-call-outcome/agent-call-outcome.ts";
import type { ImplementerResult } from "../../../../domain/implementer-result/implementer-result.ts";
import type { StepSettings } from "../../../../domain/step-settings/step-settings.ts";
import type { Check } from "../../../../domain/check/check.ts";
import type { CheckTier } from "../../../../domain/types/check-tier.ts";
import { FakeCheckRunner } from "../../check-runner/fakes/fake-check-runner.ts";
import type { AgentRunner } from "../agent-runner.ts";
import type { ImplementerInput } from "../types/implementer-input.ts";
import type { ResultRetry } from "../types/result-retry.ts";
import type { SandboxOpening } from "../types/sandbox-opening.ts";

/**
 * What one agent call comes to, with what it took, or the error it throws.
 * A call given as an outcome alone takes the default figures. Its session is
 * then a `no-result` outcome's own, or else the one a result retry resumes,
 * or else `session-<story id>`.
 */
type ScriptedCall =
  AgentCall<ImplementerResult> | AgentCallOutcome<ImplementerResult> | Error;

/**
 * What happens to one story: its sandbox doesn't open, or it opens and its
 * implementer, then each result retry, returns an outcome or throws an error.
 */
type ScriptedStory =
  | { readonly kind: "unavailable"; readonly reason: string }
  | {
      readonly kind: "opens";
      readonly implementer: ScriptedCall;
      /** The implementer's result retries, in order. Defaults to none. */
      readonly retries?: readonly ScriptedCall[];
      /**
       * Runs while the implementer works, and while each retry does, before
       * it ends, as a person's work on the host might.
       */
      readonly whileRunning?: () => void;
      /** What setup and each check come to, as the fake check runner takes it. */
      readonly checks?: ConstructorParameters<
        typeof FakeCheckRunner
      >[0]["script"];
    };

/** One thing a test can see the fake do, in the order it happened. */
type FakeAgentRunnerCall =
  | { readonly kind: "opened"; readonly story: string; readonly branch: string }
  | {
      readonly kind: "implemented";
      readonly story: string;
      readonly input: ImplementerInput;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "retried";
      readonly story: string;
      readonly retry: ResultRetry;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "setup-ran";
      readonly story: string;
      readonly command: string;
    }
  | {
      readonly kind: "check-ran";
      readonly story: string;
      readonly check: Check;
      readonly tier: CheckTier;
    }
  | { readonly kind: "closed"; readonly story: string };

/** An agent runner that replays a script, by story id, and records its calls. */
export class FakeAgentRunner implements AgentRunner {
  readonly #script: Readonly<Record<string, ScriptedStory>>;
  readonly #calls: FakeAgentRunnerCall[] = [];

  constructor(script: Readonly<Record<string, ScriptedStory>>) {
    this.#script = script;
  }

  /**
   * Every sandbox opened, agent call run, setup and check run, and sandbox
   * closed, in order.
   */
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
    const retries = [...(scripted.retries ?? [])];
    // The sandbox's agent calls and check runs, numbered as the sandcastle
    // agent runner numbers them.
    let runs = 0;
    const numbered = () => (runs += 1);
    const replay = (
      call: ScriptedCall,
      session: string,
    ): AgentCall<ImplementerResult> => {
      const number = numbered();
      scripted.whileRunning?.();
      if (call instanceof Error) throw call;
      return "kind" in call
        ? withDefaultFigures(call, `${story.id}/${number}-implementer`, session)
        : call;
    };
    return {
      kind: "opened",
      sandbox: {
        runImplementer: async (input, settings) => {
          this.#calls.push({
            kind: "implemented",
            story: story.id,
            input,
            settings,
          });
          return replay(scripted.implementer, `session-${story.id}`);
        },
        retryImplementer: async (retry, settings) => {
          this.#calls.push({
            kind: "retried",
            story: story.id,
            retry,
            settings,
          });
          const next = retries.shift();
          if (next === undefined) {
            throw new Error(
              `The fake agent runner has no retry scripted for ${story.id}.`,
            );
          }
          return replay(next, retry.session);
        },
        checks: new FakeCheckRunner({
          story: story.id,
          ...(scripted.checks === undefined ? {} : { script: scripted.checks }),
          numbered,
          log: this.#calls,
        }),
        close: async () => {
          this.#calls.push({ kind: "closed", story: story.id });
        },
      },
    };
  };
}

/**
 * An agent call that came to this outcome, with small, fixed figures, its
 * transcript named as the sandcastle agent runner names it, and this
 * session, unless the outcome holds its own.
 */
function withDefaultFigures(
  outcome: AgentCallOutcome<ImplementerResult>,
  name: string,
  session: string,
): AgentCall<ImplementerResult> {
  const terminalReason =
    outcome.kind === "ended-early"
      ? outcome.terminalReason
      : outcome.kind === "failed"
        ? undefined
        : "completed";
  return {
    outcome,
    startedAt: "2026-12-14T10:32:07.000Z",
    durationMs: 1000,
    tokens: { input: 10, output: 20, cacheRead: 300, cacheWrite: 40 },
    costUsd: 0.01,
    turns: 1,
    ...(terminalReason === undefined ? {} : { terminalReason }),
    compactions: 0,
    transcript: `${name}.transcript.jsonl`,
    session: outcome.kind === "no-result" ? outcome.session : session,
  };
}
