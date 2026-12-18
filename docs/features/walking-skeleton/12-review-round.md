---
title: Review a story with parallel lenses and triage their findings
status: drained
dependencies: [fix-loop]
---

Once a story's checks pass, its applicable lenses review its changes in parallel. Each lens is read-only, in a lens copy of its own, and triage routes every finding by its category, in code ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md), [ADR 0005](../../adr/0005-finding-categories-and-triage.md)). This story adds a story's first review round. Polishing what it routes comes in story 13.

## Acceptance criteria

- The lenses are a list in `config.yaml`. The defaults are completeness (against the acceptance criteria), conventions, security, and UI/UX. UI/UX applies only when a changed file matches the repo's configured UI globs.
- Before the round, drain adds a lens copy for each applicable lens: a detached worktree of the story's `HEAD`, in the story's folder but outside its clone. drain adds them one at a time, and removes them after the round.
- Each lens's agent call runs through the story's sandbox, in its own lens copy, in parallel with the others, with the editing tools denied (`--disallowedTools Edit,Write,NotebookEdit`).
- A lens's prompt holds the story with its acceptance criteria, the story's changes, and the output of the latest full checks, which a finding can cite as evidence. Lenses run no checks.
- A lens returns `{findings, previous}` in a `<lens-result>` block. A finding is `{id, lens, category, summary, file, lines, evidence: {source, quote}, suggestedFix}`. A finding without evidence is dropped.
- Whatever a lens leaves in its copy, such as a moved `HEAD` or changed files, is saved as a patch in the story run's logs and recorded in the ledger. Nothing the lens wrote reaches the story, and its findings still count.
- Triage routes each finding by its category:
  - to the polisher: acceptance gap, defect, security, convention, test gap, and design inside the story's changes
  - deferred to a person: accessibility, performance, and design outside the story's changes
  - dropped: suggestion
- A round that routes nothing ends the review, and the story drains. Deferred findings are kept in the story run's state, for the drain summary.
- Until story 13, a round that routes a finding makes the story need a human.
- Parallel agent calls in one sandbox don't collide over its global git config. The test provider runs sandcastle's `git config --global` commands one at a time, as stage 3's provider does with `flock` ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)).
- In the end-to-end test, the stub's lenses report findings of several categories, and each is routed as the list above says. A lens that writes a file leaves the story branch unchanged, and the lens copies are gone after the round.

## Seams under test

- **Domain: triage and which lenses apply**, as table-driven unit tests: catches a category routed the wrong way, the rule for design findings, and the UI globs.
- **The `AgentRunner` contract's suite**, for a lens call in its lens copy: catches a lens whose writes or commits reach the story; misses Docker specifics.
- **The end-to-end test**: catches parallel agent calls that collide in the sandbox.

## Notes

- Spike 5 found that lenses working in the story's own clone collide, and that denying the editing tools doesn't stop Bash from writing. Lens copies fix both ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).
- Lenses get no clean-tree wrapper. drain's wrapper changes into the lens copy after the agent-call marker.
  - Decide here whether a failed lens call needs the run that brings commits back (story 05).
  - The clean-tree wrapper saves its patch at one path per clone, so wrapped calls running in parallel in one clone would race on it.
- Starting points on the local `spike/parallel-lenses` branch: `lens-copy.ts`, and the lens schema in `lenses.ts`.
