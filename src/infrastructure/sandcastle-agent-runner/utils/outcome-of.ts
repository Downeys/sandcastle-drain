import type { SandboxRunResult } from "@ai-hero/sandcastle";
import type * as z from "zod";
import type { AgentCallOutcome } from "../../../domain/agents/agent-call-outcome/agent-call-outcome.ts";
import { parseTagged } from "../../tagged-result/parse-tagged.ts";
import type { CallEnd } from "../types/call-end.ts";

/** What a call came to, with the structured result read from its reply. */
export function outcomeOf<R>(
  end: CallEnd,
  tag: string,
  schema: z.ZodType<R>,
): AgentCallOutcome<R> {
  if (end.kind !== "ran") return end;
  const { run } = end;
  const commits = run.commits.length;

  const parsed = parseTagged(run.stdout, tag, schema);
  switch (parsed.kind) {
    case "ok":
      return { kind: "returned", result: parsed.value, commits };
    case "missing":
      return {
        kind: "no-result",
        problem: { kind: "missing" },
        commits,
        session: sessionOf(run),
      };
    case "invalid-json":
    case "fails-schema":
      return {
        kind: "no-result",
        problem: {
          kind: parsed.kind,
          detail: parsed.detail,
          block: parsed.block,
        },
        commits,
        session: sessionOf(run),
      };
    default:
      throw new Error(
        `A tagged result of an unknown kind: ${JSON.stringify(parsed satisfies never)}`,
      );
  }
}

/**
 * The session an agent call reported in its `init` line. Claude Code always
 * prints one, so a call without one means the sandbox is broken.
 */
function sessionOf(run: SandboxRunResult): string {
  const session = run.iterations.at(-1)?.sessionId;
  if (session === undefined || session === "") {
    throw new Error("An agent call in drain's sandbox reported no session.");
  }
  return session;
}
