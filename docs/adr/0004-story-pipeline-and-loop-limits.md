---
status: accepted
---

# The story pipeline and its loop limits

A short loop of implement-then-review produces work that is ready for polish, not ready for production. A reviewing agent always finds something, so reviewing until a round comes back clean never ends. drain's pipeline aims for a story that is ready for production: its acceptance criteria are met, the repo's checks pass, and every review finding has been fixed or handed to a person.

## Each story run

1. **Implement.**
   - The implementer starts a fresh session. It gets the story, its feature's description, summaries of the stories already drained in the feature, and the fast checks.
   - It works test-first and commits after every green slice.
   - It returns a structured result:
     - an outcome: `done`, `needs-human` or `split-proposed`
     - each acceptance criterion, with whether it is met and the evidence
     - a summary
   - `done` with no commits counts as `needs-human`.
2. **Fix loop.**
   - The full checks run. While they fail, the fixer fixes, resuming its own session within the loop, and the checks run again.
   - The loop stops at the first of: the checks pass; the failure fingerprint repeats the previous round's; or the fixer has run 5 times.
   - A story that is still red needs a human and isn't merged.
3. **Review round.** The applicable lenses review the story's changes in parallel, read-only. Triage routes their findings ([ADR 0005](0005-finding-categories-and-triage.md)).
4. **Polish.** If anything was routed, the polisher resolves it in a fresh session, and then the fix loop runs again.
5. **Re-review.**
   - There are at most two re-reviews, and each covers only what changed since the previous round.
   - Conventions and security always re-run. Any other lens re-runs only if it had findings routed in the previous round, and then it sees its own earlier findings.
   - A round that routes nothing ends the reviewing.
   - Findings from the last allowed round are polished and checked, but not reviewed again.
6. **Drain.** The story is squashed into the feature branch ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).

After the last story, the **feature review** runs once over the whole feature (`main...feature/<slug>`):
- three lenses: conventions, completeness against the feature's description, and security
- then one polish and the fix loop
- no re-review

## Checks

- drain runs only the checks the target repo configures. They come in two tiers: `fast` for the implementer while it works, and `full` for the fix loop.
- `init` proposes commands it finds in the repo and never invents one.
- Checks run inside the sandbox. Checks that need Docker, testcontainers, emulators or outside services stay in the repo's pull-request CI.
- The repo's setup command (installing dependencies, say) runs once per story, before the implementer.

## Steps are configurable

- Every step has its own model, effort and limits (turns, budget, `compactAt`). The steps are the implementer, the fixer, each lens and the polisher.
- These are set in config and can be overridden for one drain with `--set <step>.<key>=<value>`.
- Every step defaults to Claude Opus 5.5. Effort defaults to `xhigh` for the implementer, `max` for the security lens and `high` for the rest. Expect several times the tokens of 0.5.0, which ran at `medium`.
- Agents return structured results through sandcastle's `Output.object`, with zod schemas and 2 retries. This replaces text markers like `<promise>COMPLETE</promise>`.

## Running

- Stories run one at a time, in dependency order.
- When a story needs a human, the stories that depend on it are skipped and the rest continue.
- A story run's state is saved after every step. After an interrupted drain, the next drain skips drained stories and resumes the interrupted story run at its last completed step.
- A story that needs a human isn't resumed. Once a person sets it back to ready, it gets a new story run ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).
- `--restart <story>` discards a story's branch and state.
- When the subscription limit is reached, drain waits for the reset and retries the interrupted step.

## Considered options

- **Sending findings back to the implementer:** rejected. A fresh polisher sees the findings without the implementer's long context, which is full of the reasoning behind the code under review.
- **Reviewing until a round finds nothing:** rejected, for the reason above. Two re-reviews of only the latest changes are enough to catch what the polish broke.
- **Running stories in parallel:** rejected. Stories in one feature touch the same code, and parallel work turns into merge conflicts.

From [the rewrite plan](../rewrite-plan.md):
- Spike 4 confirms that `xhigh` and `max` effort work in print mode, and that `Output.object` works with zod 4.
- Spike 5 confirms that lenses can run in parallel on one sandbox.
