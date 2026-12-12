# Spike 1: layer-boundary lint on TypeScript 7

Throwaway code for spike 1 in [docs/rewrite-plan.md](../../docs/rewrite-plan.md). The question was which tool can enforce [ADR 0002](../../docs/adr/0002-onion-layers-and-composition-root.md)'s dependency rule on TypeScript 7, falling back to our own script if none can. The findings are recorded in ADR 0002. This branch is never merged.

## The fixture

`src/` and `test/` form a small model onion. The legal imports cover every layer, test files importing vitest and the fakes, `src/main.ts` importing everything, and a contract suite in `test/contracts/`. On top of those, 28 deliberate breaks are listed in `expected.json`:

- every forbidden direction between the layers, plus imports of `src/main.ts` and of `test/`
- each import form: value, `import type`, inline `type`, side-effect, `export … from`, `export type … from`, `export *`, dynamic `import()`, an `import()` type, a `.ts` specifier and a `#` subpath import
- packages and Node built-ins in Domain and Application
- vitest and a fake imported by production code
- an import into `src/shared/`, and `src/shared/clock.ts` itself, a file outside every layer

The fixture typechecks with `tsc` 7.0.2 and 7.1.1-rc.

## Running it

```sh
npm ci
./run-all.sh   # typechecks, runs both candidates, scores them against expected.json
```

`package.json` pins `typescript@7.1.1-rc`. To see the TypeScript 7.0 behaviour, run `npm i -E typescript@7.0.2` and then `npx depcruise --config .dependency-cruiser.mjs src test`. The guard at the top of that config stops the run with exit 1. Delete the guard and the same run reports "0 modules … cruised" and exits 0. For the swc parser, also run `npm i -E @swc/core@1` and use `.dependency-cruiser.swc.mjs`, which has no guard. `node make-scale-tree.mjs 250` writes a legal onion of 1,001 files under `scale/` for timing runs.

## Results

Caught is out of 28 breaks. A false positive is a legal import that was reported. Every run below gave 0 false positives.

| Candidate | TypeScript | Caught | Notes |
|---|---|---|---|
| dependency-cruiser 18.9.1, TypeScript's own parser | 7.1.1-rc | **28** | Exits non-zero with the `err` reporter. The `json` reporter exits 0. |
| dependency-cruiser 18.9.1 | 7.0.2 | 0 | Cruises 0 modules and exits 0, with only a warning. TypeScript 7.0 has no compiler API (`typescript` exports just its version). dependency-cruiser supports `>=2 <7 \|\| >=7.1 <8`. |
| dependency-cruiser, `tsPreCompilationDeps: false` | 7.1.1-rc | 22 | Misses every type-only import and re-export. |
| dependency-cruiser + `@swc/core` 1.16.30, `parser: "swc"` | 7.0.2 | 27 | Misses the `import()` type. Adds a native dependency. |
| dependency-cruiser, swc installed but `parser` unset | 7.0.2 | 26 | Falls back to a loose JavaScript parser and misses both `export type … from` imports. Only warns. |
| oxlint 1.97.0 `no-restricted-imports`, two overrides per layer | either | 25 | Matches import text, not resolved files. Misses the `import()` type, the import into `src/shared/` and the file outside every layer. The Rust regex engine has no lookahead. |
| … plus `typescript/consistent-type-imports` with `disallowTypeAnnotations` | either | 26 | This bans `import()` types everywhere. |
| @softarc/sheriff-core 0.20.1 | – | – | Not run: its peer range is `typescript >=4.8 <7`. |
| eslint-plugin-boundaries 7.4.5 | – | – | Not run: it needs ESLint, or oxlint's JS plugins, which are alpha and not covered by semver. |

- **Platforms:** `run-all.sh` gives the same scores on Windows 11 with Node 26.14 and on Linux (`node:24` image, Node 24.24).
- **Speed:** on the 1,001-file tree (2,751 imports, Windows), dependency-cruiser took about 5 s and oxlint about 1.5 s. About 1.4 s of each is `npx` startup.
- **The guard:** without a TypeScript it supports, dependency-cruiser skips every `.ts` file and exits 0. `getAvailableTranspilers()` reports this, so `.dependency-cruiser.mjs` throws at load time. That makes the TypeScript 7.0 run exit 1 with a clear message.

## Conclusion

dependency-cruiser on TypeScript 7.1 or later is the only candidate that caught all 28 breaks. Its config must set `tsPreCompilationDeps: true` and throw when TypeScript is missing, and CI must run it with the `err` reporter. No script of our own is needed.
