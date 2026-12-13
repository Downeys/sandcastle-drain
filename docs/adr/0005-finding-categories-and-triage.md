---
status: accepted
---

# Findings are triaged by category, in code

Reviewing agents over-flag, and they rate severity inconsistently: one lens's blocker is another's nit. What matters is what should happen to a finding, and that follows from what kind of problem it is. Convention and security findings are worth fixing nearly every time. Accessibility and performance findings often need a person's judgement instead.

## Decision

- **Lenses** are a configured list. The defaults are:
  - completeness, against the acceptance criteria
  - conventions
  - security
  - UI/UX, which applies only when the changed files match the repo's UI globs

  Each lens has its own prompt (which can be overridden), model and effort.

- **Lenses are read-only.**
  - drain denies them the editing tools with `--disallowedTools`. sandcastle's `claudeCode()` refuses `permissions` in its settings, so the flag replaces the setting.
  - Bash can still write, so each lens works in its own lens copy, and nothing it writes reaches the story ([ADR 0004](0004-story-pipeline-and-loop-limits.md)).
- **Lenses don't run the checks.** drain gives every lens the output of the full checks from the latest fix loop, which a finding can cite as evidence. So a review round never builds anything.
- **Every finding cites evidence:** quoted code with its file and lines, check output, or the acceptance criterion it fails. A finding without evidence is dropped.
- **Triage routes each finding by its category.** Triage is code, not an agent.

  | Route                                                             | Categories                                             |
  | ----------------------------------------------------------------- | ------------------------------------------------------ |
  | To the polisher                                                   | acceptance gap, defect, security, convention, test gap |
  | To the polisher if inside the story's changes, otherwise deferred | design                                                 |
  | Deferred to a person                                              | accessibility, performance                             |
  | Dropped                                                           | suggestion                                             |

- **The polisher:**
  - starts fresh
  - may refactor within the story's changes, but never adds scope
  - answers each routed finding with a disposition: `fixed`, or `declined` with a reason
- **Deferred and declined findings** go into the feature's pull request description, so a person decides. In `branch` mode they go into the drain summary instead.

Results are structured:

- A finding is `{id, lens, category, summary, file, lines, evidence: {source, quote}, suggestedFix}`.
- A lens returns `{findings, previous: [{id, resolved}]}`.
- The polisher returns `{dispositions: [{findingId, outcome, reason}], subject}`. The `subject` is optional, and only the feature review uses it, as the subject of its squash commit ([ADR 0006](0006-feature-branches-and-delivery-modes.md)).

## Considered options

- **Severity levels (blocker, major, nit):** rejected. Lenses disagree about severity, and a severity doesn't say what to do.
- **An agent doing triage:** rejected. Routing by category in code behaves the same on every run, costs nothing, and can be unit tested.
