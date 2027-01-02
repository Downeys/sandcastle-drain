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
     - optionally, a subject for the story's squash commit, in the target repo's conventions ([ADR 0006](0006-feature-branches-and-delivery-modes.md))
   - `done` with no commits counts as `needs-human`.
2. **Fix loop.**
   - The full checks run. While they fail, the fixer fixes, resuming its own session within the loop, and the checks run again.
     - Every full check runs in every round, in the config's order, even after one fails, so the fixer sees every failure at once. A check's stdout and stderr make one output, in the order the check wrote them.
     - The fixer's prompt holds the story, the full checks, and each failing check's command, exit code and output, cut to its last 20,000 characters. A resumed call's prompt holds only the checks that still fail.
     - A fixer call that fails, ends early or ends out of step makes the story need a human, and no check runs after it.
     - A file that a check writes, and that `.gitignore` doesn't cover, is uncommitted work, so it lands in the next fixer call's uncommitted patch. A repo's `.gitignore` should cover what its checks write.
   - The loop stops at the first of: the checks pass; the failure fingerprint repeats the previous round's; or the fixer has run 5 times.
   - The failure fingerprint holds each failing full check, in the config's order, with its exit code and the lines of its output that report a failure, such as `FAIL`, `error` or `✖`. drain masks times, durations and temp paths in those lines, sorts them and keeps each once. A failing check with no such line keeps all its non-empty lines. A fingerprint equal to the previous round's repeats it.
     - The failure words are a heuristic. A tool whose lines miss them falls back to all its lines, which errs towards more rounds. A check that keeps failing the same test with a different wrong value repeats, which is the intended trade.
   - A story that is still red needs a human and isn't merged.
3. **Review round.** The applicable lenses review the story's changes in parallel, read-only, each in its own lens copy (see [Lenses in parallel](#lenses-in-parallel)). Triage routes their findings ([ADR 0005](0005-finding-categories-and-triage.md)).
4. **Polish.** If the round sent the polisher anything, routed or reopened, the polisher resolves it in a fresh session, and then the fix loop runs again.
   - The polisher works in the story's clone, as the implementer and the fixer do. Its prompt holds the findings sent to it, the story, the story's whole changes since it left the feature branch, which bound its work in a re-review too, and the fast checks. It answers each finding with a disposition ([ADR 0005](0005-finding-categories-and-triage.md)).
   - A polisher call that fails, ends early, ends out of step, or has no valid result after its retries makes the story need a human, and no check runs after it.
   - A `fixed` disposition while no commit of the polisher's step reached the story branch counts as `needs-human`, as `done` with no commits does for the implementer.
   - The fix loop after the polish starts fresh: a new fixer session, its own 5 fixer runs, and its full checks' rounds counted from 0 again. A story still red after it needs a human.
5. **Re-review.**
   - There are at most two re-reviews, and each covers only what changed since the previous round. When the polish and its fix loop changed nothing, there's no re-review, and the story goes on to drain. As with no applicable lens, nothing is saved for a round that didn't happen.
   - Conventions and security always re-run. Any other lens re-runs only if one of its findings went to the polisher in the previous round, routed or reopened. The lenses keep the config's order, and the UI globs aren't checked again. Every other lens is reported as not re-running.
   - A lens that re-runs starts a fresh session, as in round 1, and never resumes its earlier one. Its prompt holds what changed since the previous round (see [What a lens is told](#lenses-in-parallel)), and its own findings that the previous round sent to the polisher, each with the polisher's disposition. It answers each of them in its result's `earlier` ([ADR 0005](0005-finding-categories-and-triage.md)).
   - A finding the polisher said it fixed, but its lens reports unresolved, is reopened. It goes to the polisher again under its id, after the round's newly routed findings, so a round that only reopens findings is still polished. A finding the polisher declined isn't reopened, whatever its lens says. It stays with a person, and the drain summary leaves it out once its lens reports it resolved.
   - Each lens's finding ids carry on across rounds ([ADR 0005](0005-finding-categories-and-triage.md)).
   - Triage's design rule still uses the story's whole changes, as the polisher does.
   - A round that sends the polisher nothing ends the reviewing.
   - Findings from the last allowed round are polished and checked, but not reviewed again.
6. **Drain.** The story is squashed into the feature branch ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).

After the last story, when the drain drained at least one story, the **feature review** runs once over the whole feature (`main...feature/<slug>`):

- It works on its own feature review branch, `feature-review/<slug>`, cut from the feature branch, in a sandbox of its own, whose id is `_feature-review`.
- Its lenses are the config's but UI/UX, in the config's order, each with its own step settings. UI/UX reviews only a story's UI files. With the default lenses, they are completeness against the feature's description, conventions and security. When no lens applies, there is no feature review.
- The lenses get the full check runs from the last fix loop of the last story this drain drained. Those ran on the tree the feature branch holds now, since nothing else moves it during a drain, so no check runs before the lenses.
- Triage routes their findings as in a story's review round, against the feature's changes. When it routes nothing, the feature review ends there, and nothing lands.
- Otherwise the setup runs, then one polish and the fix loop. There is no re-review.
- When the fix loop ends green, and the polish changed something, it lands on the feature branch as one squash commit ([ADR 0006](0006-feature-branches-and-delivery-modes.md)). When the fix loop ends red, or its sandbox, setup, a lens or the polisher has a problem, or the feature branch moved while it ran, nothing lands, and drain says the feature review needs a human, and why.
- It has no state file, and touches no story's status. Its outcome, and its deferred and declined findings, are kept in the drain's result, for the drain summary.

## Checks

- drain runs only the checks the target repo configures. They come in two tiers: `fast` for the implementer while it works, and `full` for the fix loop.
- The target repo names them in `.sandcastle-drain/config.yaml`, under `checks.fast` and `checks.full`, each a list of checks with a `name` and the command to `run`. Its setup command is `setup`.
  - At least one full check is required, so drain refuses to start without the file. Fast checks and setup are optional.
  - A check's name is letters, digits, `.`, `_` and `-`, starting with a letter or digit, and unique in its tier, since it names the check's log file. drain checks the file as it checks `steps`, and refuses an unknown key.
- `init` proposes commands it finds in the repo and never invents one.
- Checks run inside the sandbox. Checks that need Docker, testcontainers, emulators or outside services stay in the repo's pull-request CI.
- The repo's setup command (installing dependencies, say) runs once per story, in the story's sandbox, before the implementer. If it fails, the story needs a human, with the setup's exit code and the end of its output in the reason, and no agent call runs.

## Steps are configurable

- Every step has its own model, effort and limits (turns, budget, `compactAt`). The steps are the implementer, the fixer, each lens and the polisher.
- These are set in `.sandcastle-drain/config.yaml` as `steps.<step>.<key>`, with each lens under its own name, such as `steps.security.effort`. They can be overridden for one drain with `--set <step>.<key>=<value>`.
  - drain checks the file with zod before a drain starts, and stops on every problem at once, naming each key. It refuses an unknown step or key, a key with no value, and a `compactAt` under 100,000 tokens, which Claude Code ignores ([ADR 0007](0007-compact-early-instead-of-splitting.md)).
  - The turn limit and the budget apply to each agent call, result retries and limit retries included, since Claude Code counts them per invocation.
- Every step defaults to Claude Opus 5.5. Effort defaults to `xhigh` for the implementer, `max` for the security lens and `high` for the rest. Expect several times the tokens of 0.5.0, which ran at `medium`.
  - drain passes the effort on every agent call. Without `--effort`, Claude Code runs at `medium`.
  - Spike 4 confirmed that `xhigh` and `max` take effect in print mode.
- The implementer, the lenses and the polisher return structured results, checked against zod schemas, with 2 retries. This replaces text markers like `<promise>COMPLETE</promise>`. The fixer returns none, because the checks judge its work.
  - drain reads a result the way sandcastle's `Output.object` does. It takes the last block in the agent's output with the step's tag, such as `<implementer-result>`, unwraps any code fence, parses the JSON and checks it against the step's schema.
  - A result that fails the check is retried in the same session. drain resumes the session with `--resume`, which finds it in the story's Claude folder, and sends back zod's errors in `Output.object`'s wording.
    - Only the parser detail is drain's own: the JSON parser's message, or zod's prettified errors. `Output.object` sends zod's issues as JSON, and `{}` for a JSON error.
  - Each retry is an agent call of its own. In spike 4, a retry took one turn and about 6 seconds.

## Running

- Stories run one at a time, in dependency order.
- When a story needs a human, the stories that depend on it are skipped and the rest continue.
- A story run's state is saved after every step. After an interrupted drain, the next drain skips drained stories and resumes the interrupted story run at its last completed step.
  - The state holds the story, its story run's number, its story branch, each completed step with its outcome and the session of its last agent call, and how the story run ended. It's in `.sandcastle-drain/runs/story-runs/<feature>/<story>/<n>.json`, a file for each story run, numbered from 1 for each story. It's kept outside any drain's folder, since a story run can outlast its drain.
    - Each round of the fix loop's full checks is a step of its own. It holds its round, each check's outcome and the round's failure fingerprint, so a resumed fix loop can tell a repeat of the last round. Each fixer step holds the round its agent call starts, its outcome and its session, which the next round's fixer call resumes.
    - Each review round is one step, saved once after every lens has settled, since a step can't be saved while another is being saved. It holds its round, the story's `head` on the host that the lenses reviewed, the `sandboxHead` their lens copies started from, each lens's last agent call with its outcome and session, where triage routed the findings: to the polisher, deferred, or dropped with the reason, and the earlier findings it reopened. A re-review is a review-round step of its own, with its round. A resumed review round runs again from the start.
    - The polisher's step holds the review round it answers, its last agent call's outcome and session, and its declined findings, each whole with its reason. It's saved whatever the call came to, so the declined findings outlive a story that needs a human.
    - The fix loop after a polish counts its rounds from 0 again, so a resume tells the two fix loops apart by the polisher's step between them.
  - drain saves it three times:
    - when the story run starts, before its story branch is cut, with no steps, so a story that needs a human before any step still has a state
    - after each step
    - when the story run ends, with its outcome, before the story's status is written
  - Each save writes the whole state, with every key in a fixed order and `null` for anything absent, as the ledger does ([ADR 0008](0008-token-ledger-and-experiment-labels.md)). It writes a temp file beside the state, flushed to the disk, and renames it over the state, so a save cut short leaves the last one. On Windows, an antivirus or the indexer can hold a file for a moment, so the rename is retried for about 1.3 s.
  - A save that fails stops the drain, and the story stays in progress, as if the drain had stopped between the step and its save.
  - Resume must expect a state up to one step behind its story branch, since a drain can stop after a step's commits reach the story branch and before the step is saved.
- A story that needs a human isn't resumed. Once a person sets it back to ready, it gets a new story run ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).
- `--restart <story>` discards a story's branch and state.
- **A failed agent call's commits come back right away.** Closing a sandbox brings nothing back.
  - sandcastle 0.20 brings a failed call's commits back itself, and lists them on its error. But it says nothing when that sync fails, and brings nothing back after a call goes silent.
  - So right after a failed agent call, drain brings back the rest with one more run, of a command that does nothing.
  - Then it runs the tree check, as after every agent call ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)). The check is never skipped.
  - **A call that goes silent** fails at sandcastle's idle timeout, but sandcastle never stops the agent's process. So before the run that brings its commits back, drain stops the call's agent and what it started, and the agent can't commit after the tree check.
    - Every call's idle timeout is 900 s. sandcastle's default of 600 s equals the longest that Claude Code's Bash tool lets a command run, and a Bash command prints nothing to the stream while it runs.
- **When the subscription limit is reached,** drain waits for the reset and retries the interrupted agent call.
  - In place of a reply, Claude Code writes an assistant message with `"error": "rate_limit"` and text such as "You've hit your session limit · resets 4:30am (UTC)". The agent call then exits 1. Its `result` event has `is_error`, `api_error_status` 429 and no `terminal_reason`.
  - A call that sandcastle says failed hit the limit when its stream held that error in the agent's own assistant event, whose `parent_tool_use_id` is `null`. A subagent's error, or a reply that quotes one, isn't a limit hit. drain checks for a limit hit before an early end, since the hit has no `terminal_reason`.
  - The reset time comes from the `rate_limit_event` that every agent call emits: `resetsAt`, in Unix seconds, for the five-hour and the seven-day window. The text's time has no date.
    - drain reads the call's latest event. The window that ran out is one whose `status` is `rejected`, the one that resets last if several are. Otherwise it's the window the event's `rateLimitType` names, with the event's `resetsAt`.
    - A wrong guess corrects itself: the limit retry hits the limit again, and its own event names the window.
  - That event's `status` turns from `allowed` to `allowed_warning` once a window passes 90%.
  - drain waits until 10 s after the reset, then runs a limit retry (GLOSSARY.md), which resumes the stopped call's session with `--resume`, as a result retry does.
    - Its prompt says the limit has reset, so the agent carries on where it stopped. The implementer, the fixer and the polisher are also told their commits are kept, and that anything they left uncommitted was discarded ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)), so they check `git status` and `git log` and redo what's missing. A step with a structured result is asked for its block again.
    - The stopped call's commits, those sandcastle lists on its error and any the bring-back run brings, count toward its step's. So a limit retry that's done with no commit of its own still drains its story.
    - A limit retry uses up no result retry. In a review round, each lens waits on its own, while the others go on.
  - The story needs a human when the stopped call's stream gave no reset time or no session, or when the call hits the limit again after 5 limit retries in a row. The ledger still records each call that hit the limit, as `rate-limited`.
  - Spike 4 took this shape from the session files of a real limit hit in drain 0.5.0, and replayed it through sandcastle. It didn't see a live limit hit in print mode's stream, so no recording shows a `rejected` status yet.
- **An unusable Claude token stops the drain.** A token expires a year after `claude setup-token` makes it, and a person can revoke it sooner.
  - Every later agent call would fail the same way, and no story is to blame. Marking each remaining story as needing a human would only make a person set them all back.
  - In place of a reply, Claude Code writes its authentication error on the agent's own assistant event, as it does a limit hit's. drain recognizes it the same way, and checks for it before an early end. The error's exact shape comes from a recording made with an invalid token, which costs nothing.
  - drain stops at once. In a review round, it first waits for every lens to settle. The story stays in progress, with its state at its last completed step, so a resume can pick it up. No later story starts, the feature review doesn't run, and no drain summary is written.
  - The ledger records the call with an outcome of its own. drain exits non-zero, and says how to renew the token: `claude setup-token`, then the new token in `CLAUDE_CODE_OAUTH_TOKEN` ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
  - drain doesn't check the token before the first story. That would spend a model call on every drain, and the first agent call finds a bad token within seconds.
- **An agent call that ends early** exits 1. Only its `result` event says why, in `is_error` and `terminal_reason`:
  - `max_turns` or `budget_exhausted` when the step's limits stop it. The budget works on a subscription and is counted at list prices.
    - sandcastle 0.20 lets such a call succeed. It reads the limit from the event's `subtype`, `error_max_turns` or `error_max_budget_usd`.
    - It would then start another iteration in a fresh context, so drain runs every call with `maxIterations: 1`.
  - `rapid_refill_breaker` when compaction keeps refilling the context ([ADR 0007](0007-compact-early-instead-of-splitting.md)). That call's `subtype` is `success`, so `subtype` alone isn't enough. sandcastle says it failed.
  - When sandcastle says a call failed, its error doesn't say why: when the `result` event has no text, the error holds raw stream lines.
  - So drain reads the `result` event itself, through its wrapper of the agent's `parseStreamLine`, which sandcastle calls on every line of the stream. A call whose `terminal_reason` is anything but `completed` has ended early, whether sandcastle says it failed or not. A failed call with `completed`, or with no `result` event, has failed, and drain trusts any other call that sandcastle says succeeded.
  - A story whose agent call ended early needs a human. Its reason names the `terminal_reason` and what it means for the step's settings, such as "it reached its maxTurns limit".

## Lenses in parallel

Spike 5 ran a review round's four lenses at once on one story's sandbox.

- **Each lens works in its own lens copy.**
  - Before a review round, drain adds a detached `git worktree` of the story's HEAD for each lens. The copies go in the story's folder, outside its clone, as `lenses/<lens>` beside it. drain adds them one at a time, because `git worktree add` writes into the clone's `.git`. If one can't be added, drain removes those it added.
  - A lens's agent call still goes through the story's `Sandbox.run()`. drain's wrapper changes into the lens copy, after the agent-call marker ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
  - A lens's agent calls take their numbers in the sandbox's one sequence when they start, so lenses that start together are numbered in the order they started. A result retry starts when the call before it ends, so the retries' numbers follow the order the lenses finish in. A limit retry takes its number when it starts, after the wait. Their logs are named for the lens, such as `6-security.transcript.jsonl`.
  - After the agent call, drain saves anything the lens left in its copy (a moved HEAD or changed files) as one patch from the copy's base, `<n>-<lens>.leftovers.patch` in the story run's logs, and records it in the ledger. Then it resets the copy to its base, so a result retry starts from the story's code. The lens's findings still count, because nothing it wrote can reach the story.
  - drain removes the copies after the round. Lenses get no clean-tree wrapper.
- **The story checks.** Lenses get no bring-back run, since none of their commits may reach the story. Instead, after each lens's call, drain checks the story:
  1. sandcastle brought no commit from the call's run to the story branch.
  2. The tree check passes ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
  3. The story's clone has no changes.

  A story check that fails ends the call out of step, and drain saves the sandbox's commits, as after any other agent call. That catches a lens that writes into the clone through Bash, or moves the story branch from its copy.

- **A round waits for every lens.**
  - drain waits until every lens's agent calls have settled before it removes the copies, so it never removes a copy under a running agent.
  - A lens has a problem when its agent call fails, ends early or ends out of step, or when it has no valid structured result after its 2 result retries. Any problem means the story needs a human, and the reason names each lens that had one.
  - If an agent call throws, drain still removes the copies, then rethrows the first error.
  - Each lens's step starts, in the config's order, before any lens runs, and ends, in the same order, once all of them settle. Their agent calls, and so their ledger lines, end in the order the lenses finish.
  - A story with no applicable lens has no review round. Nothing is saved, and the story goes on to drain.

- **What a lens is told.** Its prompt holds the story with its acceptance criteria, the lens's focus, the story's changes, and the latest run of each full check, with its output cut to its last 20,000 characters, as the fixer's is.
  - The changes give the story's base commit and every changed file with its counts. Then they give each file's whole diff, in the changes' order, while it fits in what is left of 100,000 characters. A diff that doesn't fit is skipped, never cut, and the next file is tried. Each skipped file is listed with the `git diff <base> HEAD -- '<file>'` command that prints it.
  - The whole diff was rejected, because a lockfile can flood it, and so was a lens that runs git itself, which is less exact and easy to skim.
  - In round 1, the base is the merge-base from before the sandbox opened, so it has the same id on the host and in the sandbox. The story's own commits come back to the host through `git am`, so their ids differ.
  - In a re-review, the changes are what changed since the previous round. drain computes them on the host, from the story branch's tip that the previous round reviewed, its `head`, to the tip now. The prompt names the previous round's `sandboxHead` as their base, since that's the commit the lens copies have. Its tree is the same as the host's `head`: sandcastle never rewrites the sandbox branch, and the tree check after every polisher and fixer call keeps the two trees equal. The prompt also holds the lens's earlier findings, each with the polisher's disposition, and the rule that `earlier` answers each exactly once.
- **Why copies.** In spike 5, four lenses in the story's own clone collided:
  - When the first lens finished, its clean-tree wrapper discarded the other lenses' files (9 of 12, over three rounds) and saved them in its own patch.
  - A lens that committed through Bash put its commit on the story branch. The lenses' sync-backs overlapped on the host, and sandcastle reported "Patch application failed" two or three times a round.
  - Denying the editing tools doesn't prevent this. `--disallowedTools` takes the Write tool away, but Bash still writes.
  - With lens copies, nothing a lens wrote or committed reached the story's clone or the host, and every sync-back found nothing to bring back.
- **The lenses share their story's Claude folder.** It needed no change. 20 agent calls that started four at a time, and four `--resume` calls at once, didn't collide over `.claude.json`. Claude files each lens copy's sessions under a project of its own.
- **Runs that start together** collided over the container's `~/.gitconfig`, which sandcastle writes at the start of every run. drain's provider serializes those writes ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
- **A parallel round lasts as long as its slowest lens.**
  - In spike 5, four Opus lenses on a small story took 241 s in parallel and 387 s one after another.
  - The security lens, at `max`, took 4 to 5 minutes of that, and over 60% of the round's cost at list prices.
  - One round used about 8% of the five-hour window.

## Considered options

- **Sending findings back to the implementer:** rejected. A fresh polisher sees the findings without the implementer's long context, which is full of the reasoning behind the code under review.
- **Reviewing until a round finds nothing:** rejected, for the reason above. Two re-reviews of only the latest changes are enough to catch what the polish broke.
- **Running the lenses one after another:** rejected. A round would take the sum of its lenses' times instead of the longest one, 60% longer in spike 5, and lens copies make parallel lenses safe.
- **Lenses in the story's own clone:** rejected after spike 5, for the collisions above.
- **Running stories in parallel:** rejected. Stories in one feature touch the same code, and parallel work turns into merge conflicts.
- **sandcastle's `Output.object`:** rejected after spike 4.
  - Only the top-level `run()` takes it, and `run()` makes and closes a sandbox for each call. drain keeps one sandbox for all of a story's steps ([ADR 0003](0003-isolated-docker-sandbox-and-host-credentials.md)).
  - Its retries fail on an isolated provider. Before resuming a session, `run()` looks for the session file on the host, and sandcastle copies one there only through a bind mount. In spike 4 the retry threw `resumeSession "<id>" not found`.
