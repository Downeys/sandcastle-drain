import type { ResultProblem } from "./types/result-problem.ts";

/** What one agent call came to, with its structured result `R`. */
export type AgentCallOutcome<R> =
  | {
      readonly kind: "returned";
      readonly result: R;
      /**
       * The commits of this call that reached the story branch on the host.
       * A step's outcome counts the commits of all its agent calls.
       */
      readonly commits: number;
    }
  /** The call exited non-zero, reported an error, or went silent. */
  | { readonly kind: "failed"; readonly reason: string }
  /**
   * An early end (GLOSSARY.md): Claude Code stopped the call before its agent
   * finished, such as at its step's turn limit or budget. Its commits reach
   * the story branch on the host as a failed call's do.
   */
  | {
      readonly kind: "ended-early";
      /** Why, as the call's `result` event gives it, such as `max_turns`. */
      readonly terminalReason: string;
      /** The `result` event's text, on one line, if it has any. */
      readonly detail?: string;
    }
  | {
      readonly kind: "no-result";
      readonly problem: ResultProblem;
      /** As for `returned`. */
      readonly commits: number;
      /** The call's session (GLOSSARY.md), which a result retry resumes. */
      readonly session: string;
    }
  /**
   * After the call, the story branch on the host doesn't hold what the
   * sandbox holds (GLOSSARY.md), whatever the call itself came to.
   */
  | { readonly kind: "out-of-step"; readonly reason: string };
