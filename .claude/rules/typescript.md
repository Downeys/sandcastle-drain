---
paths:
  - "**/*.ts"
---

# TypeScript

- **Toolchain.** TypeScript 7 (the native compiler), Node 24 and ESM only.
  - Lint with oxlint in type-aware mode. typescript-eslint doesn't support TypeScript 7.
  - Format with prettier.
  - Import a relative module by its `.ts` file name (`./story-run.ts`). Node 24 then runs `src/` without a build, and the build rewrites the names to `.js`.
- **Names** come from [GLOSSARY.md](../../GLOSSARY.md).
  - File names are kebab-case and named for the one thing the file exports (`story-run.ts` exports `StoryRun`). [file-layout.md](file-layout.md) says which folder a file goes in.
  - Use named exports.
- **Parse at the edge.** The adapter that reads external data parses it with a zod schema into Domain types. External data means config files, agent output, tracker responses, CLI arguments and environment variables. Past the edge, code works with exact types.
- **Expected outcomes are values.** A check run, an agent call or a tracker update returns a discriminated union, such as `{ kind: "green" } | { kind: "red"; fingerprint: FailureFingerprint }`. Callers switch over it exhaustively. Throw only for bugs, and for environment failures that nothing can recover from.
- **Portability.** Build paths with `node:path`, and start child processes without a shell. That way the same code runs on Windows, macOS and Linux hosts.
- **Dependencies.** Prefer Node built-ins. A commit that adds a runtime dependency says why in its message.
