import type { ResultProblem } from "./types/result-problem.ts";

/** What one agent call came to, with its structured result `R`. */
export type AgentCallOutcome<R> =
  | {
      readonly kind: "returned";
      readonly result: R;
      /** The commits of this call that reached the story branch on the host. */
      readonly commits: number;
    }
  /** The call exited non-zero, reported an error, or went silent. */
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "no-result"; readonly problem: ResultProblem };
