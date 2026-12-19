---
title: Re-review what the polish changed
status: drained
dependencies: [polish]
---

A polish can break what the first review round passed, but reviewing until a round comes back clean never ends. So drain re-reviews at most twice, each time only what changed since the previous round ([ADR 0004](../../adr/0004-story-pipeline-and-loop-limits.md)).

## Acceptance criteria

- After a polish, a re-review covers only the changes since the previous review round.
- The conventions and security lenses always re-run. Any other lens re-runs only if it had findings routed in the previous round. It then sees its own earlier findings, and reports in `previous` whether each one is resolved.
- A review round that routes nothing ends the reviewing, and the story drains.
- A story gets at most two re-reviews. The findings of the last allowed round are polished and checked, but not reviewed again.
- In the end-to-end test, a re-review follows the polish, and only the lenses the rule selects run in it.

## Seams under test

- **Domain: which lenses re-run, and when the reviewing ends**, as unit tests: catches mistakes in the lens selection and the round limit.
- **The use case**, with fakes: catches a third re-review, and reviewing that stops too early.
- **The end-to-end test**: catches a re-review that covers more than the polish changed.
