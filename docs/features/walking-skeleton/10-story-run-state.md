---
title: Save a story run's state after every step
status: drained
dependencies: [feature-branch]
---

After an interrupted drain, the next drain will resume the interrupted story run at its last completed step ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)). Resume itself comes in stage 4. This story saves the state that resume will need after every step, and each later story that adds a step adds that step's state.

## Acceptance criteria

- A story run's state is saved through the `StoryRunRepository` contract after every step, under `.sandcastle-drain/runs/`, where the next drain can find it.
- The state holds the story, its story run's number, its story branch, the steps completed with each one's outcome, and the session ids that a later step resumes.
- An interrupted save never leaves a half-written state behind.
- After the end-to-end test's drain, each story's state shows its steps and its outcome.

## Seams under test

- **The `StoryRunRepository` contract's suite**, run against its fake and against the file adapter: catches a state that doesn't survive a round trip, and a save that isn't atomic.
- **The use case**, with fakes, where a fake `AgentRunner` fails at step N and the saved state shows the steps up to N: catches a step whose state isn't saved; misses the file format.

## Notes

- Later stories add their own state: the fix loop's rounds and failure fingerprints, the review rounds, findings and dispositions.
