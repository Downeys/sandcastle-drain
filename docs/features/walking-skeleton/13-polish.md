---
title: Polish the routed findings
status: drained
dependencies: [review-round]
---

The polisher resolves the findings that triage routed to it, within the story's changes, and then the fix loop runs again ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md), [ADR 0005](../../adr/0005-finding-categories-and-triage.md)). It starts fresh, so it sees the findings without the implementer's long context.

## Acceptance criteria

- When a review round routes findings, the polisher starts a fresh session with them, the story and its changes. It may refactor within the story's changes, but never adds scope.
- The polisher returns `{dispositions: [{findingId, outcome, reason}]}` in a `<polisher-result>` block, where the outcome is `fixed` or `declined`. Every routed finding gets exactly one disposition. A result that misses one fails its schema and is retried.
- After the polisher, the fix loop runs again. A story whose checks still fail needs a human.
- Declined findings are kept with their reasons in the story run's state, beside the deferred ones, for the drain summary.
- Until story 14, a story whose checks pass after its polish drains.
- In the end-to-end test, the stub's polisher fixes one routed finding and declines another. The story drains with the polisher's commit, and the declined finding is in the story run's state.

## Seams under test

- **The use case**, with fakes: catches a polish that isn't followed by the fix loop, and a story that drains while red after its polish.
- **Domain: the dispositions cover the routed findings**, as unit tests: catches a missing or an extra disposition.
- **The end-to-end test**: catches a polish that doesn't land with its story.
