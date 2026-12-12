# sandcastle-drain

drain is a CLI that turns a feature's stories into reviewed, tested commits on a feature branch. Its Claude Code agents work in a Docker sandbox built on `@ai-hero/sandcastle`.

**The rewrite is in progress.** `src/`, `docker/` and `scripts/` still hold drain 0.5.0 (tag `v0.5.0`) until the repo setup in [docs/rewrite-plan.md](docs/rewrite-plan.md) replaces them. Treat that code as reference only, and build new code to the ADRs.

- **Plan**: [docs/rewrite-plan.md](docs/rewrite-plan.md) shows the current stage and the open spikes.
- **Decisions**: before changing something an ADR in [docs/adr/](docs/adr/) decides, read that ADR. `docs/adr/archive/` describes 0.5.0 only.
- **Words**: [GLOSSARY.md](GLOSSARY.md) names every domain concept. Code, tests, prompts and docs use its terms. Add a new or renamed concept to the glossary in the same change.

## Working here

- Build test-first with the `tdd` skill. Diagnose anything broken or slow with the `diagnosing-bugs` skill.
- Commit messages follow Conventional Commits, such as `feat(ledger): record compactions per agent call`.
- `@ai-hero/sandcastle` is pinned to an exact version because its API moves quickly. Upgrade it in a commit of its own, after reading its changelog.
- drain runs on Windows, macOS and Linux hosts and moves commits in and out of a Linux sandbox. To keep that working, text files are LF everywhere (`.gitattributes`).
