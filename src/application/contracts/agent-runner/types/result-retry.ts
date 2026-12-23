import type { ResultProblem } from "../../../../domain/agents/agent-call-outcome/types/result-problem.ts";

/** What a result retry (GLOSSARY.md) resumes, and what it sends back. */
export type ResultRetry = {
  readonly kind: "result-retry";
  /** The session of the agent call whose result was missing or invalid. */
  readonly session: string;
  /** What was wrong with that call's result. */
  readonly problem: ResultProblem;
  /** How many retries are left after this one, which the agent is told. */
  readonly retriesLeft: number;
};
