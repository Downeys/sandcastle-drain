import type { AgentCall } from "../../../../domain/agents/agent-call/agent-call.ts";
import type { AgentCallOutcome } from "../../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import type { Finding } from "../../../../domain/review/finding/finding.ts";
import type { ImplementerResult } from "../../../../domain/agents/implementer-result/implementer-result.ts";
import type { Lens } from "../../../../domain/agents/lens/lens.ts";
import type { LensResult } from "../../../../domain/agents/lens-result/lens-result.ts";
import type { PolisherResult } from "../../../../domain/agents/polisher-result/polisher-result.ts";
import type { StepSettings } from "../../../../domain/agents/step-settings/step-settings.ts";
import type { Check } from "../../../../domain/checks/check/check.ts";
import type { CheckTier } from "../../../../domain/checks/check-tier/check-tier.ts";
import type { AgentStep } from "../../../../domain/agents/agent-step/agent-step.ts";
import { FakeCheckRunner } from "../../check-runner/fakes/fake-check-runner.ts";
import type { AgentRunner } from "../agent-runner.ts";
import type { FixerInput } from "../types/fixer-input.ts";
import type { FixerResume } from "../types/fixer-resume.ts";
import type { ImplementerInput } from "../types/implementer-input.ts";
import type { LensCopies } from "../types/lens-copies.ts";
import type { LensCopiesAddition } from "../types/lens-copies-addition.ts";
import type { LensInput } from "../types/lens-input.ts";
import type { LimitRetry } from "../types/limit-retry.ts";
import type { PolisherInput } from "../types/polisher-input.ts";
import type { ResultRetry } from "../types/result-retry.ts";
import type { SandboxOpening } from "../types/sandbox-opening.ts";

/**
 * What one agent call comes to, with its structured result `R` and what it
 * took, or the error it throws. A call given as an outcome alone takes the
 * default figures. Its session is then a `no-result` or `rate-limited`
 * outcome's own, or else the one the call resumes, or else
 * `session-<story id>` for the implementer, `fixer-session-<story id>` for
 * the fixer and `polisher-session-<story id>` for the polisher. A
 * `rate-limited` call has no `terminalReason`, as a real limit hit's `result`
 * event has none.
 */
type ScriptedCall<R> = AgentCall<R> | AgentCallOutcome<R> | Error;

/**
 * A lens's agent call, which may wait to end until `until` settles, so a
 * test can say in which order parallel lenses end.
 */
type ScriptedLensCall =
  | ScriptedCall<LensResult>
  | {
      readonly call: ScriptedCall<LensResult>;
      readonly until: Promise<void>;
    };

/** What an unscripted lens's agent call comes to: no findings. */
const NO_FINDINGS: AgentCallOutcome<LensResult> = {
  kind: "returned",
  result: { findings: [], earlier: [] },
  commits: 0,
};

/**
 * What happens in one sandbox, by its id: it doesn't open, or it opens and
 * its implementer, then each result retry, returns an outcome or throws an
 * error. A sandbox with no implementer scripted, such as the feature
 * review's, throws if its implementer is called.
 */
type ScriptedStory =
  | { readonly kind: "unavailable"; readonly reason: string }
  | {
      readonly kind: "opens";
      readonly implementer?: ScriptedCall<ImplementerResult>;
      /**
       * The implementer's result retries and limit retries, in order.
       * Defaults to none.
       */
      readonly retries?: readonly ScriptedCall<ImplementerResult>[];
      /**
       * The fixer's agent calls, in order: the fix loop's first, then each
       * that resumes it or is its limit retry. Defaults to none.
       */
      readonly fixer?: readonly ScriptedCall<null>[];
      /**
       * The polisher's agent calls, in order: its first, then each result
       * retry or limit retry. Defaults to none. The fake replays them as
       * they are, and checks no dispositions against the findings.
       */
      readonly polisher?: readonly ScriptedCall<PolisherResult>[];
      /**
       * Each lens's agent calls, in order, across the story's review rounds:
       * each round's first, then each result retry or limit retry. A lens
       * with none left finds nothing.
       */
      readonly lenses?: Partial<Record<Lens, readonly ScriptedLensCall[]>>;
      /** Adding the lens copies fails, for this reason. */
      readonly lensCopies?: { readonly fails: string };
      /**
       * Runs while each implementer's, fixer's and polisher's agent call
       * works, before it ends, as a person's work on the host might, or the
       * agent's own commits would. It's told the call's step.
       */
      readonly whileRunning?: (step: AgentStep) => void;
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
      readonly retry: ResultRetry | LimitRetry;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "fixed";
      readonly story: string;
      readonly input: FixerInput;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "fixer-resumed";
      readonly story: string;
      readonly resume: FixerResume;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "fixer-retried";
      readonly story: string;
      readonly retry: LimitRetry;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "polished";
      readonly story: string;
      readonly input: PolisherInput;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "polisher-retried";
      readonly story: string;
      readonly findings: readonly Finding[];
      readonly retry: ResultRetry | LimitRetry;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "lens-copies-added";
      readonly story: string;
      readonly lenses: readonly Lens[];
    }
  | {
      readonly kind: "lens-ran";
      readonly story: string;
      readonly lens: Lens;
      readonly input: LensInput;
      readonly settings: StepSettings;
    }
  | {
      readonly kind: "lens-retried";
      readonly story: string;
      readonly lens: Lens;
      readonly input: LensInput;
      readonly retry: ResultRetry | LimitRetry;
      readonly settings: StepSettings;
    }
  | { readonly kind: "lens-copies-removed"; readonly story: string }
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
   * Every sandbox opened, agent call run, setup and check run, lens copies
   * added and removed, and sandbox closed, in order.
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
    const fixes = [...(scripted.fixer ?? [])];
    const polishes = [...(scripted.polisher ?? [])];
    // Each lens's calls, consumed across every set of lens copies.
    const lensCalls = new Map(
      Object.entries(scripted.lenses ?? {}).map(([lens, calls]) => [
        lens,
        [...calls],
      ]),
    );
    let additions = 0;
    // The sandbox's agent calls and check runs, numbered as the sandcastle
    // agent runner numbers them.
    let runs = 0;
    const numbered = () => (runs += 1);
    const replay = <R>(
      call: ScriptedCall<R>,
      step: AgentStep,
      session: string,
    ): AgentCall<R> => {
      const number = numbered();
      scripted.whileRunning?.(step);
      if (call instanceof Error) throw call;
      return "kind" in call
        ? withDefaultFigures(call, `${story.id}/${number}-${step}`, session)
        : call;
    };
    const nextFix = (): ScriptedCall<null> => {
      const next = fixes.shift();
      if (next === undefined) {
        throw new Error(
          `The fake agent runner has no fixer call scripted for ${story.id}.`,
        );
      }
      return next;
    };
    const nextPolish = (): ScriptedCall<PolisherResult> => {
      const next = polishes.shift();
      if (next === undefined) {
        throw new Error(
          `The fake agent runner has no polisher call scripted for ${story.id}.`,
        );
      }
      return next;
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
          if (scripted.implementer === undefined) {
            throw new Error(
              `The fake agent runner has no implementer scripted for ${story.id}.`,
            );
          }
          return replay(
            scripted.implementer,
            "implementer",
            `session-${story.id}`,
          );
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
          return replay(next, "implementer", retry.session);
        },
        addLensCopies: async (lenses) => {
          if (scripted.lensCopies !== undefined) {
            return { kind: "failed", reason: scripted.lensCopies.fails };
          }
          additions += 1;
          return this.#addLensCopies(story.id, lenses, {
            lensCalls,
            sandboxHead: `sandbox-head-${story.id}-${additions}`,
            numbered,
          });
        },
        runFixer: async (input, settings) => {
          this.#calls.push({ kind: "fixed", story: story.id, input, settings });
          return replay(nextFix(), "fixer", `fixer-session-${story.id}`);
        },
        resumeFixer: async (resume, settings) => {
          this.#calls.push({
            kind: "fixer-resumed",
            story: story.id,
            resume,
            settings,
          });
          return replay(nextFix(), "fixer", resume.session);
        },
        retryFixer: async (retry, settings) => {
          this.#calls.push({
            kind: "fixer-retried",
            story: story.id,
            retry,
            settings,
          });
          return replay(nextFix(), "fixer", retry.session);
        },
        runPolisher: async (input, settings) => {
          this.#calls.push({
            kind: "polished",
            story: story.id,
            input,
            settings,
          });
          return replay(
            nextPolish(),
            "polisher",
            `polisher-session-${story.id}`,
          );
        },
        retryPolisher: async (findings, retry, settings) => {
          this.#calls.push({
            kind: "polisher-retried",
            story: story.id,
            findings,
            retry,
            settings,
          });
          return replay(nextPolish(), "polisher", retry.session);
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

  /**
   * A story's lens copies, one for each of `lenses`, whose agent calls take
   * the next of each lens's scripted calls, and are numbered as they start,
   * in the sandbox's sequence.
   */
  #addLensCopies(
    story: string,
    lenses: readonly Lens[],
    {
      lensCalls,
      sandboxHead,
      numbered,
    }: {
      /** Each lens's scripted calls not yet made, which this takes from. */
      readonly lensCalls: Map<string, ScriptedLensCall[]>;
      readonly sandboxHead: string;
      readonly numbered: () => number;
    },
  ): LensCopiesAddition {
    this.#calls.push({ kind: "lens-copies-added", story, lenses });
    const replay = async (
      lens: Lens,
      scriptedCall: ScriptedLensCall,
      session: string,
    ): Promise<AgentCall<LensResult>> => {
      const number = numbered();
      const { call, until } =
        scriptedCall instanceof Error || !("until" in scriptedCall)
          ? { call: scriptedCall, until: undefined }
          : scriptedCall;
      await until;
      if (call instanceof Error) throw call;
      return "kind" in call
        ? withDefaultFigures(call, `${story}/${number}-${lens}`, session)
        : call;
    };
    const queueOf = (lens: Lens): ScriptedLensCall[] => {
      if (!lenses.includes(lens)) {
        throw new Error(`The fake agent runner has no lens copy for ${lens}.`);
      }
      const queue = lensCalls.get(lens) ?? [];
      lensCalls.set(lens, queue);
      return queue;
    };
    const copies: LensCopies = {
      sandboxHead,
      runLens: async (lens, input, settings) => {
        const queue = queueOf(lens);
        this.#calls.push({ kind: "lens-ran", story, lens, input, settings });
        return replay(
          lens,
          queue.shift() ?? NO_FINDINGS,
          `lens-session-${story}-${lens}`,
        );
      },
      retryLens: async (lens, input, retry, settings) => {
        const queue = queueOf(lens);
        this.#calls.push({
          kind: "lens-retried",
          story,
          lens,
          input,
          retry,
          settings,
        });
        const next = queue.shift();
        if (next === undefined) {
          throw new Error(
            `The fake agent runner has no retry scripted for ${story}'s ${lens} lens.`,
          );
        }
        return replay(lens, next, retry.session);
      },
      remove: async () => {
        this.#calls.push({ kind: "lens-copies-removed", story });
      },
    };
    return { kind: "added", copies };
  }
}

/**
 * An agent call that came to this outcome, with small, fixed figures, its
 * transcript named as the sandcastle agent runner names it, and this
 * session, unless the outcome holds its own.
 */
function withDefaultFigures<R>(
  outcome: AgentCallOutcome<R>,
  name: string,
  session: string,
): AgentCall<R> {
  const terminalReason =
    outcome.kind === "ended-early"
      ? outcome.terminalReason
      : outcome.kind === "failed" || outcome.kind === "rate-limited"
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
    session:
      outcome.kind === "no-result" || outcome.kind === "rate-limited"
        ? (outcome.session ?? session)
        : session,
  };
}
