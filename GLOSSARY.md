# sandcastle-drain

drain turns a feature's stories into reviewed, tested code on one branch, using Claude Code agents in a sandbox. Its code, tests, prompts and docs all use these words.

## Language

### Work

**Feature**:
A goal delivered as one branch and one pull request, made of stories.
_Avoid_: epic, spec, project, milestone

**Story**:
One slice of a feature that can be implemented and reviewed on its own, judged by its acceptance criteria.
_Avoid_: issue, ticket, task, card

**Acceptance criteria**:
The checkable statements that say when a story does what it should.
_Avoid_: requirements, AC

**Dependency**:
A story that must be drained before another story can start.
_Avoid_: blocker, prerequisite

**Tracker**:
Where a team keeps its features and stories, such as local files or GitHub.
_Avoid_: issue source, backlog, queue

**Target repo**:
The repository drain works on.
_Avoid_: host repo, consumer, project

**Config**:
A target repo's settings for drain, in `.sandcastle-drain/config.yaml`, such as each step's settings.
_Avoid_: options, preferences

**Host**:
The machine drain itself runs on, outside any sandbox. It is the only place credentials are used.
_Avoid_: local machine

### Drains

**Drain**:
One `run` of drain over one feature: its ready stories, then the feature review.
_Avoid_: job, batch, sweep

**Drain order**:
The order a drain takes a feature's stories in: each story after its dependencies, ties broken by the story's number.
_Avoid_: queue order, schedule

**Story run**:
One attempt at one story, from implementation until the story is drained or needs a human.
_Avoid_: iteration, pass

**Step**:
One stage of a story run, done by one agent or by the checks.
_Avoid_: phase, task

**Draft**:
The state of a story a person is still writing, which drain doesn't start. A draft pull request is something else.
_Avoid_: new, todo

**Ready**:
The state of a story a person has cleared for drain to start.
_Avoid_: open, queued, approved

**In progress**:
The state of a story whose story run has started and not yet ended.
_Avoid_: running, active, WIP

**Drained**:
The state of a story whose work passed review and landed on its feature branch.
_Avoid_: done, merged, completed

**Needs human**:
The state of a story that drain stopped on because it needs a person's decision.
_Avoid_: failed, rejected, parked, blocked

**Drain note**:
The dated line drain adds to a story when its story run ends, saying why it drained or needs a human.
_Avoid_: log entry, status comment

**Skipped**:
What becomes of a ready story that a drain doesn't start, most often because a story it depends on, directly or not, isn't drained. Its status stays as it was.
_Avoid_: blocked, deferred

**Split proposal**:
An implementer's claim that a story is really several stories, along with the stories it suggests.
_Avoid_: auto-split

### Agents

**Implementer**:
The agent that builds a story test-first against its acceptance criteria.
_Avoid_: coder, developer, worker

**Fixer**:
The agent that makes failing checks pass without changing what the story does.
_Avoid_: CI fixer, repairer

**Lens**:
One review perspective, such as completeness, conventions, security or UI/UX, applied by its own agent.
_Avoid_: reviewer, critic, auditor

**Lens copy**:
A lens's own throwaway copy of its story's code in the sandbox, or of the feature's in the feature review. Nothing the lens does there reaches the branch it reviews.
_Avoid_: lens worktree, lens clone

**Polisher**:
The agent that resolves the findings routed to it, within the story's changes, or the feature's in the feature review.
_Avoid_: refactorer, cleanup agent

**Agent call**:
One invocation of an agent for one agent step.
_Avoid_: agent run, turn

**Agent step**:
A step done by one agent: the implementer's, the fixer's, the polisher's or one lens's. Each has its own step settings.
_Avoid_: agent phase, agent stage

**Step settings**:
The model, effort, turn limit, budget and compaction window that every agent call of one agent step runs with.
_Avoid_: agent options, step config

**Early end**:
An agent call that Claude Code stopped before its agent finished, such as at its step's turn limit or budget, but not at the subscription limit. Its story needs a human.
_Avoid_: timeout, abort

**Subscription limit**:
How much of a Claude subscription its five-hour and seven-day windows allow. When an agent call reaches it, drain waits for the window to reset, then resumes the call.
_Avoid_: quota, usage limit, session limit (the agent call outcome's name, `rate-limited`, follows Claude Code's `rate_limit`)

**Session**:
An agent's conversation with its model, kept in its story's Claude folder, which a later agent call can resume.
_Avoid_: conversation, thread, chat

**Result retry**:
An agent call that resumes the session of an agent call whose structured result was missing or invalid, to ask for the result again.
_Avoid_: re-run, repair

**Limit retry**:
An agent call that resumes the session of an agent call the subscription limit stopped, once the limit has reset.
_Avoid_: resume, rate-limit retry

**Structured result**:
The JSON an agent ends its agent call with, in a block tagged for its step, such as `<implementer-result>`. drain checks it against the step's schema before it trusts it.
_Avoid_: output, response, report

**Sandbox**:
The isolated place where a story run's agents and checks work on their own copy of the story branch, out of reach of the host's credentials. Each story run has one of its own, and only commits come back out of it.
_Avoid_: container (the drain container holds every sandbox of a drain), worktree, VM

**Out of step**:
The state of a story's sandbox when, after an agent call, the story branch on the host doesn't hold what the sandbox holds. The story then needs a human.
_Avoid_: out of sync, diverged, mismatch

**Drain container**:
The one Docker container that holds every sandbox of a drain. It starts before the drain's first story and is removed when the drain ends.
_Avoid_: sandbox (each story run has its own, inside it), box, VM

**Sandbox image**:
The Docker image a drain container runs: drain's `node` or `jvm` image, or the target repo's extension of one in `.sandcastle-drain/Dockerfile`.
_Avoid_: container image, environment

**Base image**:
One of the two sandbox images that drain ships, `node` and `jvm`, which a target repo's own sandbox image extends.
_Avoid_: parent image, stock image

**Cache volume**:
A target repo's Docker volume, which keeps its package caches and Gradle's build cache warm across stories and drains.
_Avoid_: cache mount, shared cache

**Claude token**:
The token from `claude setup-token` that agent calls reach Claude with. It's the only credential inside a sandbox, and only agent calls get it.
_Avoid_: API key, credentials, auth token

**Self-test**:
The checks drain runs in the drain container before the drain's first story, which prove that an agent call can reach no credential but the Claude token.
_Avoid_: preflight, probe, doctor (the command that runs it on its own)

### Checks

**Check**:
A command the target repo configures to verify its code, such as its tests, type check or linter.
_Avoid_: gate, validation

**Check tier**:
A named set of checks. The implementer runs the _fast_ tier while it works; the _full_ tier decides whether a story is green.
_Avoid_: level, profile

**Check run**:
One run of one check in a story's sandbox, with its exit code and output.
_Avoid_: check execution, test run

**Setup**:
The target repo's command that prepares a fresh copy of a story's code, such as installing dependencies.
_Avoid_: bootstrap, install step

**Fix loop**:
Check runs and fixer calls alternating until the checks pass, the same failure repeats, or the limit is reached.
_Avoid_: retry loop, CI loop

**Failure fingerprint**:
A normalized description of which checks failed and why. It tells a repeated failure from a new one.
_Avoid_: error signature, hash

### Review

**Review round**:
Every applicable lens reviewing a story's changes once.
_Avoid_: pass, iteration

**Changes**:
What a branch holds that the branch it was cut from doesn't, file by file: a story branch against its feature branch, or, for the feature review, the feature branch against `main`. A re-review's changes are a story branch's since the commit the previous review round reviewed.
_Avoid_: diff (for the concept), changeset, delta

**Re-review**:
A review round after the first, limited to what changed since the previous round.
_Avoid_: second pass, follow-up review

**Review loop**:
A story's review rounds, each one that sends findings to the polisher followed by its polish and fix loop, until a round sends the polisher nothing, the polish changed nothing, or the re-reviews run out.
_Avoid_: review cycle, review pass

**Feature review**:
The single review round over a whole feature after its last story, together with its polish and checks.
_Avoid_: final review, feature-level pass

**Finding**:
One problem a lens reports, with its evidence.
_Avoid_: issue, comment, nit, blocker

**Evidence**:
What a finding cites to prove it: quoted code, check output, an acceptance criterion, or the feature's description.
_Avoid_: proof, justification

**Category**:
The kind of problem a finding describes, such as a defect, a convention or accessibility. It decides what happens to the finding.
_Avoid_: severity, priority

**Triage**:
Routing each finding by its category: to the polisher, to a person, or dropped.
_Avoid_: filtering, grading

**Deferred finding**:
A finding left for a person to decide on.
_Avoid_: follow-up, tech debt, backlog item

**Declined finding**:
A finding routed to the polisher that it declined to fix, with its reason, left for a person to decide on.
_Avoid_: rejected finding, won't-fix

**Earlier finding**:
A lens's finding that the previous review round sent to the polisher. In a re-review, the lens is told of it with its disposition, and says whether it's resolved.
_Avoid_: previous finding, old finding

**Reopened finding**:
An earlier finding the polisher said it fixed that its lens reports unresolved, so it goes to the polisher again.
_Avoid_: regressed finding, reopened issue

**Disposition**:
The polisher's answer to a finding routed to it: fixed, or declined with a reason.
_Avoid_: resolution, status

### Delivery

**Feature branch**:
The branch that collects a feature's drained stories until the feature is delivered.
_Avoid_: epic branch, integration branch

**Story branch**:
The branch a story run works on, cut from the feature branch.
_Avoid_: work branch, topic branch

**Feature review branch**:
The branch the feature review works on, cut from the feature branch.
_Avoid_: review branch

**Squash commit**:
The one commit in which a drained story's work, or the feature review's polish, lands on its feature branch. drain makes it on the host, and its message names the story, or the feature review.
_Avoid_: landing commit, merge commit

**Delivery mode**:
How a drain hands its feature over: as a local branch, as a pull request for a person to merge, or merged by drain.
_Avoid_: ship mode, merge strategy

### Accounting

**Ledger**:
The record of every agent call and check run, with its time and tokens.
_Avoid_: log, telemetry, usage report

**Ledger line**:
One line of the ledger: one agent call's or one check run's time and tokens, and what it came to.
_Avoid_: entry, record, row

**Transcript**:
The raw stream of one agent call, saved in its drain's folder. The agent call's ledger line points to it.
_Avoid_: log, stream dump

**Drain summary**:
The Markdown file a drain writes beside its ledger: what became of each story, the time and tokens per story and step, and the findings left for a person. An implementer's summary of its story is something else.
_Avoid_: report (the `report` command is something else), run log

**Experiment label**:
A name given to a drain so its ledger can be compared with drains run under other settings.
_Avoid_: tag, plain "label" (GitHub labels are something else)
