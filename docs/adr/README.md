# Architectural Decision Records

Each ADR lives in its own file named `NNNN-short-title.md`. See https://adr.github.io for format guidance.

The sandcastle-drain reviewer reads this directory and flags any diff that contradicts a written ADR.

## When to write one

- A material architectural choice (database, language feature, framework, persistence strategy).
- An exception to a default rule from `src/content/principles/` (e.g. a paid managed service over an OSS alternative — see `personal-use-tradeoffs.md`).
- A rename of a domain concept in the host glossary (`GLOSSARY.md`, or `CONTEXT.md` on older hosts — see [ADR 0006](0006-glossary-file-name.md)).

## Format

Short. One page. The minimum: **Context** (the problem), **Decision** (what we chose), **Consequences** (what this commits us to). Optional: alternatives considered, references.

## Index

- [0001 — Compiled library + staged content](0001-compiled-library-and-staged-content.md)
- [0002 — Shift fast checks left into the implementer](0002-shift-fast-checks-left.md)
- [0003 — sandcastle-drain owns the generic Visual-Iteration Engine](0003-owns-visual-iteration-engine.md)
- [0004 — Visual-Iteration Engine as a drain pipeline step](0004-visual-engine-drain-integration.md)
- [0005 — Visual-Iteration Engine execution architecture](0005-visual-engine-execution-architecture.md)
- [0006 — Glossary file name: prefer GLOSSARY.md, fall back to CONTEXT.md](0006-glossary-file-name.md)
