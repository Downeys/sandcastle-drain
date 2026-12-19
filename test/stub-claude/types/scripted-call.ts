import type { ResultFields } from "./result-fields.ts";
import type { ScriptedCommit } from "./scripted-commit.ts";
import type { StreamStep } from "./stream-step.ts";

/**
 * One agent call the stub answers. A call is answered by the one scripted call
 * whose texts its prompt contains, every one of them, and whose
 * `matchesBefore` is the number of earlier calls whose prompts contain every
 * one of those texts too. A call that none, or several, answer fails.
 *
 * Calls that run in parallel must differ by text. Otherwise which of them
 * comes first depends on timing.
 */
export type ScriptedCall = {
  /**
   * Text that the prompt of the call this answers contains, or several
   * texts, each of which it contains, such as a step's role line and a
   * story's text.
   */
  readonly promptContains: string | readonly string[];
  /** How many earlier calls' prompts contain the same texts. Defaults to 0. */
  readonly matchesBefore?: number;
  /** The session id the call reports. Defaults to a new id, and `--resume` wins over both. */
  readonly sessionId?: string;
  /** The commits the call makes in its working folder, in order. */
  readonly commits?: readonly ScriptedCommit[];
  /**
   * Files the call writes after its commits and leaves uncommitted, by POSIX
   * path relative to the working folder: edits to tracked files, or new ones.
   * A file given as `{ base64 }` gets exactly those bytes, such as text that
   * isn't UTF-8.
   */
  readonly uncommitted?: Readonly<
    Record<string, string | { readonly base64: string }>
  >;
  /**
   * The git commands the call runs in its working folder after its files, in
   * order, each as git's arguments, such as one that moves a branch.
   */
  readonly git?: readonly (readonly string[])[];
  /**
   * The events between `system/init` and the `result`, in order. Defaults to
   * one assistant text, the result's.
   */
  readonly stream?: readonly StreamStep[];
  /** Fields of the call's `result` event, in Claude Code's names, over the defaults. */
  readonly result?: ResultFields;
  /**
   * Fields the call's `result` event leaves out, such as a field an older
   * Claude Code doesn't print.
   */
  readonly resultWithout?: readonly (keyof ResultFields)[];
  /**
   * The call ends before its `result` event, as a call does when it's killed
   * or loses its connection.
   */
  readonly cutOff?: true;
  /**
   * The call prints no events at all, not even its `system/init`, as Claude
   * Code does when it fails before it starts.
   */
  readonly failsToStart?: true;
  /**
   * The call's exit code. Defaults to 1 if the call fails to start, is cut
   * off or its result is an error, else 0, as Claude Code's.
   */
  readonly exitCode?: number;
};
