# 0006 — Glossary file name: prefer GLOSSARY.md, fall back to CONTEXT.md

## Context

Upstream `mattpocock/skills` v1.3.0 renamed the project glossary from `CONTEXT.md` to `GLOSSARY.md`. The sandcastle-drain reviewer rubric was bound to `CONTEXT.md` (via `HostRubricFlags.hasContextMd` + the `HAS_CONTEXT_MD` template branches in [`src/prompts/reviewer.md.tpl`](https://github.com/Downeys/sandcastle-drain/blob/v0.5.0/src/prompts/reviewer.md.tpl)), while hosts refreshing `.claude/skills/` at the recommended `v1.3` pin now have their implementer agent reading `GLOSSARY.md`.

Left unresolved, a fresh-skills host would have the implementer populating one file while the reviewer enforced another — the nomenclature-binding rubric check silently targets the wrong file, and the `CONTEXT.md` stub the template ships with suppresses the check entirely on fresh checkouts.

The rubric is a public contract (see [README.md](https://github.com/Downeys/sandcastle-drain/blob/v0.5.0/README.md) → "Versioning discipline"). Any change that affects what the reviewer enforces ships in a minor bump pre-1.0.

## Decision

**Accept both filenames, prefer `GLOSSARY.md`, fall back to `CONTEXT.md`.**

1. `HostRubricFlags.hasContextMd` (boolean) is replaced with `HostRubricFlags.glossaryFile` typed `'GLOSSARY.md' | 'CONTEXT.md' | null`. The first filename in that preference order that exists at the host root and is non-empty wins. `null` means "no usable glossary" and strips the nomenclature-binding rubric category entirely (the existing empty-stub behaviour).
2. The reviewer prompt template's `HAS_CONTEXT_MD` conditional blocks become `HAS_GLOSSARY` blocks and name the detected file via `{{GLOSSARY_FILE}}`, so the reviewer reads and cites whichever file the host actually populated.
3. Detection stays memoized per `cwd` (`detectRubricFlags` / `resetRubricFlagsCache`) — one pair of disk probes per drain.
4. This repo's own glossary is renamed from `CONTEXT.md` to `GLOSSARY.md` via `git mv`, and the links that point at it are updated.
5. The `local/domain-names-match-context-md` ESLint rule keeps its historical name — the rule's *behaviour* widens to accept either glossary file, but renaming the rule would churn every host's `.eslintrc`.

### Alternatives considered

- **Stay on `CONTEXT.md` only.** Rejected: upstream has moved, and hosts following the recommended `v1.3` pin will hit the silent-mismatch failure described above.
- **Hard rename to `GLOSSARY.md` with no fallback.** Rejected: hosts that pinned sandcastle-drain's majors at `~x.y` but refresh their own `CONTEXT.md` manually would silently lose the nomenclature check on upgrade. The fallback is cheap (one extra `existsSync` per drain) and buys a quiet migration window.

## Consequences

- **Rubric change → minor bump.** The reviewer now enforces names against whichever glossary file the host provides, and the rubric body cites that filename in findings. Pre-1.0, breaking-change shape; bump 0.4.x → 0.5.0. Hosts pinning `^0.4.y` stay on the old `CONTEXT.md`-only rubric until they move.
- **Fresh-skills hosts (`v1.3`+) work by default.** Their implementer reads `GLOSSARY.md`, their reviewer enforces against `GLOSSARY.md` — no manual fix required.
- **Older hosts with an existing `CONTEXT.md` keep working.** The fallback path means no silent regression for anyone who hasn't yet migrated.
- **One future file-name migration carried forward.** If upstream renames again, the same pattern applies — add the new name at the head of the preference list and keep the older ones as fallbacks until a major gets filed to prune them.
