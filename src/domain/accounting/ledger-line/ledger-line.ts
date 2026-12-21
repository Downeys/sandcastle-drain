import type { AgentCallOutcome } from "../../agents/agent-call-outcome/agent-call-outcome.ts";
import type { CheckRun } from "../../checks/check-run/check-run.ts";
import type { StepSettings } from "../../agents/step-settings/step-settings.ts";
import type { CheckTier } from "../../checks/check-tier/check-tier.ts";
import type { AgentStep } from "../../agents/agent-step/agent-step.ts";
import type { Tokens } from "../tokens/tokens.ts";

/**
 * One line of the ledger (GLOSSARY.md, ADR 0008): one agent call's time and
 * tokens, or one check run's time, and what it came to. A figure drain
 * doesn't know, such as the tokens of a call that printed no `result`
 * event, is `null`.
 */
export type LedgerLine =
  | {
      readonly kind: "agent-call";
      /** The drain's id, the UTC time it started, such as `2026-12-14T103205Z`. */
      readonly drain: string;
      /** The feature's slug. */
      readonly feature: string;
      /** The story's id, or `null` in the feature review. */
      readonly story: string | null;
      readonly step: AgentStep;
      /** The model drain passed. */
      readonly model: string;
      /** The effort drain passed, which Claude Code may have lowered. */
      readonly effort: StepSettings["effort"];
      /** The drain's experiment label (GLOSSARY.md), or `""`. */
      readonly label: string;
      /** When the call started, in ISO 8601 UTC. */
      readonly startedAt: string;
      readonly durationMs: number;
      readonly tokens: Tokens | null;
      /** The call's cost at list prices, in US dollars. */
      readonly costUsd: number | null;
      readonly costBasis: "list";
      readonly turns: number | null;
      /** How many times Claude Code compacted the call's context. */
      readonly compactions: number;
      readonly outcome: AgentCallOutcome<unknown>["kind"];
      /** Why Claude Code ended the call, such as `completed` or `max_turns`. */
      readonly terminalReason: string | null;
      /** The call's transcript (GLOSSARY.md), as a POSIX path from the drain's folder. */
      readonly transcript: string;
      /**
       * The patch of what the call left behind, as a POSIX path from the
       * drain's folder, or `null` if it left nothing.
       */
      readonly leftovers: string | null;
    }
  | {
      readonly kind: "check-run";
      /** As for an agent call's line. */
      readonly drain: string;
      readonly feature: string;
      readonly story: string | null;
      /** The check's name. */
      readonly check: string;
      readonly tier: CheckTier;
      readonly label: string;
      /** When the check started, in ISO 8601 UTC. */
      readonly startedAt: string;
      readonly durationMs: number;
      readonly outcome: CheckRun["outcome"]["kind"];
      /** What the check's command exited with: 0 once it passes. */
      readonly exitCode: number;
      /**
       * The check's part of the failure fingerprint (GLOSSARY.md): its
       * failure lines, or `null` once it passes.
       */
      readonly fingerprint: readonly string[] | null;
      /** The check run's log, as a POSIX path from the drain's folder. */
      readonly output: string;
    };
