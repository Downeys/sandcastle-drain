# Architecture decision records

An ADR records a decision that meets three tests: it is hard to reverse, it would surprise a newcomer, and it came out of a real trade-off. Decisions that fail any of these don't get one.

- **Files** are numbered in order, `NNNN-short-slug.md`, and never renumbered.
- **Content**: a title, then the context, the decision and the reason. Add "Considered options" only when a rejected option is worth remembering.
- **Status** goes in frontmatter. An ADR that depends on a spike in [the rewrite plan](../rewrite-plan.md) stays `proposed` until the spike passes. Then it becomes `accepted` and records what the spike found.
- **Changing an accepted decision** means writing a new ADR and marking the old one `superseded by ADR-NNNN`.

[archive/](archive/) holds the six ADRs of drain 0.5.0 (tag `v0.5.0`). They describe code the rewrite replaced.
