/**
 * What a limit retry says (ADR 0004): the subscription limit has reset, so
 * the agent can carry on where it stopped. An agent whose commits reach the
 * story is told they're kept, and that what it left uncommitted was
 * discarded (ADR 0003), so it checks what's there and redoes what's missing.
 * A lens isn't, since nothing it does in its copy is kept. A step with a
 * structured result is asked for its block, tagged `tag`, again.
 */
export function limitRetryPrompt({
  tag,
  commitsKept,
}: {
  readonly tag?: string;
  readonly commitsKept: boolean;
}): string {
  return [
    "The subscription limit has reset, so you can go on.",
    ...(commitsKept
      ? [
          "Your commits are kept, but anything you left uncommitted was discarded. Check `git status` and `git log`, and redo what's missing.",
        ]
      : []),
    tag === undefined
      ? "Carry on where you stopped."
      : `Carry on where you stopped. When you're done, end your reply with your <${tag}> block, as you were asked.`,
  ].join("\n\n");
}
