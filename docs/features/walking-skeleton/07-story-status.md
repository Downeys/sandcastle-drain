---
title: Keep each story's status in its file, and skip the dependents of a story that needs a human
status: ready
dependencies: [feature-branch]
---

A person sees where each story stands in the story's own file, and sets it back to ready there ([ADR 0001](../../adr/0001-rewrite-as-a-cli-on-sandcastle.md)). drain skips the stories that depend on a story that needs a human, and carries on with the rest ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)). A re-run then passes over what's already drained, and a story set back to ready starts again on a fresh branch ([ADR 0006](../../adr/0006-feature-branches-and-delivery-modes.md)).

## Acceptance criteria

- When a story run starts, drain sets the story's `status` to `in-progress` in its file in the working tree.
- When the story run ends, drain sets `status` to `drained` or `needs-human`, and appends a dated note saying why under a `## Drain notes` heading. For a story that needs a human, the note names the story branch to look at.
- drain changes only the `status` line and the notes. The rest of the file stays as it was, byte for byte. These writes are the only change drain makes to the user's tracked files (story 04).
- A drain starts only stories whose status is `ready`.
- A story is skipped in this drain when any of its dependencies, direct or indirect, needs a human or isn't drained. drain shows why, leaves the skipped story's status as it was, and carries on with the rest.
- When a person sets a story that needed a human back to `ready`, the next drain starts a new story run for it. The old story branch is kept as `<branch>-attempt-<n>`.
- In the end-to-end test, a story that depends on the story that needs a human is skipped, and a second `drain run` drains nothing new.

## Seams under test

- **Domain: which stories start and which are skipped**, as unit tests: catches indirect dependencies and states other than ready; misses the files.
- **The `Tracker` port's contract suite**, with status writes: catches a write that changes more than the status line and the notes, and keeps the fake honest.
- **The end-to-end test**: catches a status that's never written, and a skipped story that runs anyway.

## Notes

- The local tracker's drained status is always `drained`. A configurable one belongs to the GitHub tracker, in stage 4.
- An interrupted drain leaves its story `in-progress`. Picking that story run up again is resume's job, in stage 4.
