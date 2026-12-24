import type { AgentCall } from "../../../../domain/agents/agent-call/agent-call.ts";
import type { Lens } from "../../../../domain/agents/lens/lens.ts";
import type { LensResult } from "../../../../domain/agents/lens-result/lens-result.ts";
import type { StepSettings } from "../../../../domain/agents/step-settings/step-settings.ts";
import type { LensInput } from "./lens-input.ts";
import type { LimitRetry } from "./limit-retry.ts";
import type { ResultRetry } from "./result-retry.ts";

/**
 * A review round's lens copies (GLOSSARY.md) in a story's sandbox, one for
 * each lens, each cut from the same commit. A lens's agent calls run in its
 * own copy, so lenses can run at once, and nothing a lens commits or writes
 * there reaches the story. What a call left behind is saved as its
 * leftovers, and its copy is reset for its next call.
 *
 * After each lens's call, the story is checked: a call that changed the
 * story's own clone or its branch, or whose commits sandcastle brought to the
 * host, ends `out-of-step`.
 */
export type LensCopies = {
  /** The sandbox's commit that each copy was cut from. */
  readonly sandboxHead: string;
  /**
   * Runs a lens on the changes it's told of, in its copy, in a new session,
   * with the lens's step settings, and reads its structured result: its
   * findings numbered from `input.numberFrom`, and an `earlier` that must
   * answer each of `input.earlier` exactly once. Throws for a lens that has
   * no copy.
   */
  readonly runLens: (
    lens: Lens,
    input: LensInput,
    settings: StepSettings,
  ) => Promise<AgentCall<LensResult>>;
  /**
   * A result retry or a limit retry (GLOSSARY.md) of a lens's agent call, in
   * the lens's copy, as the implementer's are. `input` is what the lens was
   * told, against which its result is read again. A lens's limit retry isn't
   * told of commits, since nothing it does in its copy is kept.
   */
  readonly retryLens: (
    lens: Lens,
    input: LensInput,
    retry: ResultRetry | LimitRetry,
    settings: StepSettings,
  ) => Promise<AgentCall<LensResult>>;
  /**
   * Removes every copy. Call it once no lens's agent call is running. Throws
   * if a copy can't be removed.
   */
  readonly remove: () => Promise<void>;
};
