import type { AgentProvider } from "@ai-hero/sandcastle";
import { LEFTOVERS_FILE } from "../constants/leftovers-file.ts";

/**
 * Leaves the sandbox's working tree clean once the agent exits (ADR 0003).
 * sandcastle carries uncommitted and untracked files to the host after every
 * run, and applies them again after every later run, which breaks the
 * story's next sync. It has no hook between the agent's exit and that sync,
 * so this wraps the agent's command.
 *
 * Anything the agent left uncommitted, tracked or untracked, is saved as a
 * binary patch in the clone's git dir, as `LEFTOVERS_FILE`, then discarded.
 * Ignored files, such as `node_modules`, stay. The runner collects the patch
 * into the story run's logs.
 */
export function withCleanTree(agent: AgentProvider): AgentProvider {
  return {
    ...agent,
    buildPrintCommand: (options) => {
      const inner = agent.buildPrintCommand(options);
      return { ...inner, command: cleanTreeCommand(inner.command) };
    },
  };
}

/**
 * The agent's command in a subshell, so an `exit` in it can't skip the
 * clean-up, which follows it. The clean-up's own output stays quiet, because
 * sandcastle puts a failed command's stderr in its error. Every variable of
 * the wrapper's starts with `drain_`, so it can't clash with one the agent
 * call exports.
 */
function cleanTreeCommand(command: string): string {
  return `drain_git_dir="$(git rev-parse --absolute-git-dir)"
(
${command}
)
drain_status=$?
if ! {
  [ -n "$drain_git_dir" ] &&
  drain_changes="$(git status --porcelain)" &&
  if [ -n "$drain_changes" ]; then
    git add -A &&
    git diff --cached --binary HEAD > "$drain_git_dir/${LEFTOVERS_FILE}" &&
    git reset -q --hard HEAD &&
    git clean -fdq
  fi
} > /dev/null 2>&1; then
  echo "drain couldn't save and discard what the agent left uncommitted." >&2
  if [ "$drain_status" -eq 0 ]; then drain_status=1; fi
fi
exit "$drain_status"`;
}
