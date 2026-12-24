import type { SandboxRunResult } from "@ai-hero/sandcastle";
import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";

/** What an agent call came to, before drain reads its result. */
export type CallEnd =
  | { readonly kind: "ran"; readonly run: SandboxRunResult }
  | Extract<
      AgentCallOutcome<never>,
      {
        readonly kind:
          "failed" | "ended-early" | "rate-limited" | "out-of-step";
      }
    >;
