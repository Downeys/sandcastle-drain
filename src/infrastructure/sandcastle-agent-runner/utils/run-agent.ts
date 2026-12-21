import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AgentProvider } from "@ai-hero/sandcastle";
import { SYNC_ERRORS } from "../constants/sync-errors.ts";
import type { CallEnd } from "../types/call-end.ts";
import type { OpenSandbox } from "../types/open-sandbox.ts";
import type { RanCall } from "../types/ran-call.ts";
import type { ResultEvent } from "../types/result-event.ts";
import { isTagged } from "./is-tagged.ts";
import { oneLine } from "./one-line.ts";
import { syncFailure } from "./sync-failure.ts";
import { watchingStream } from "./watching-stream.ts";

/**
 * Runs an agent call in the sandbox, its agent wrapped by `wrap`, and times
 * it by the runner's clock, which it reads right before and right after the
 * call. It maps sandcastle's errors to what the call came to, saves the
 * call's stream as its transcript, `<call>.transcript.jsonl`, and then lets
 * `after` check what the call left.
 */
export async function runAgent(
  open: OpenSandbox,
  {
    call,
    agent,
    wrap,
    prompt,
    name,
    after,
  }: {
    /** The call's name in the story run's logs: `<n>-<step>`. */
    readonly call: string;
    readonly agent: AgentProvider;
    readonly wrap: (watched: AgentProvider) => AgentProvider;
    readonly prompt: string;
    /** sandcastle's name for the run, which its log lines show. */
    readonly name: string;
    readonly after: (
      end: CallEnd,
    ) => Promise<{ readonly end: CallEnd; readonly leftovers?: string }>;
  },
): Promise<RanCall> {
  const stream = watchingStream(agent);
  const wrapped = wrap(stream.agent);
  let end: CallEnd;
  const started = open.now();
  try {
    end = {
      kind: "ran",
      run: await open.sandbox.run({ agent: wrapped, prompt, name }),
    };
  } catch (error) {
    if (isTagged(error, ["AgentError"])) {
      end = earlyEnd(stream.watched().result) ?? {
        kind: "failed",
        reason: oneLine(error.message),
      };
    } else if (isTagged(error, ["AgentIdleTimeoutError"])) {
      end = { kind: "failed", reason: oneLine(error.message) };
    } else if (isTagged(error, SYNC_ERRORS)) {
      end = { kind: "out-of-step", reason: syncFailure(error) };
    } else {
      throw error;
    }
  }
  const ended = open.now();
  const { result, session, compactions, lines } = stream.watched();
  const transcript = `${call}.transcript.jsonl`;
  await mkdir(open.logs, { recursive: true });
  await writeFile(
    path.join(open.logs, transcript),
    lines.map((line) => `${line}\n`).join(""),
  );
  const checked = await after(end);
  return {
    end: checked.end,
    startedAt: started.toISOString(),
    durationMs: ended.getTime() - started.getTime(),
    ...(result === undefined ? {} : { result }),
    ...(session === undefined ? {} : { session }),
    compactions,
    transcript: `${open.story}/${transcript}`,
    ...(checked.leftovers === undefined
      ? {}
      : { leftovers: `${open.story}/${checked.leftovers}` }),
  };
}

/**
 * An early end (GLOSSARY.md), if a failed call's `result` event names a
 * `terminal_reason` other than `completed`. sandcastle's own error then holds
 * only stream lines (ADR 0004), so the event's text is the detail.
 */
function earlyEnd(event: ResultEvent | undefined): CallEnd | undefined {
  const terminalReason = event?.terminalReason;
  if (terminalReason === undefined || terminalReason === "completed") {
    return undefined;
  }
  const detail = oneLine(event?.text ?? "");
  return {
    kind: "ended-early",
    terminalReason,
    ...(detail === "" ? {} : { detail }),
  };
}
