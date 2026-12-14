---
status: accepted
---

# Onion layers with one composition root

drain's core has to be testable without Docker, git or a model: that means the story pipeline, triage and scheduling. drain is also meant to be a model codebase. So the code is split into four layers with a strict inward dependency rule, and one composition root wires them together.

- **Domain** imports nothing outside itself. It holds the entities, value objects and domain events, plus the policies: triage, the fix-loop stop rule, re-review lens selection, and story scheduling.
- **Application** imports Domain. It holds the use cases and defines a contract for everything they need from outside. A contract is either:
  - a **repository**, one per aggregate root, each backed by a Domain entity, or
  - a **gateway**, for a capability with no entity behind it: agent runner, check runner, git, pull-request host, clock.
- **Infrastructure** imports Application's contracts, Domain, and any library it needs, and implements the contracts. It is the only layer that touches sandcastle, Docker, git, trackers or the file system.
- **Presentation** (the CLI) imports Application, plus terminal libraries such as commander.
- **`src/main.ts`**, the composition root, is the only file that imports every layer. It builds the adapters and hands them to the use cases.

Use cases call contracts with plain `async`/`await`. Domain events announce what happened, such as a step starting, an agent call finishing or a finding being triaged. The ledger, the progress display and the logs subscribe to them, and the pipeline never waits on a subscriber.

CI fails any import that breaks the dependency rule. Test files follow the same direction, and may also import the test framework and the fakes.

[dependency-cruiser](https://github.com/sverweij/dependency-cruiser) enforces the rule. Spike 1 in [the rewrite plan](../rewrite-plan.md) ran the candidates that work on TypeScript 7 against a model onion with 28 deliberate breaks, and dependency-cruiser was the only one that caught them all. The breaks included type-only imports and re-exports, dynamic `import()` calls, `import()` types, `#` subpath imports, and a file outside every layer. dependency-cruiser resolves each import to a file before it applies the rule, and it flagged no legal import. It gave the same result on Windows and Linux, and checked 1,000 files in about five seconds. It needs three things:

- **TypeScript 7.1 or later.** dependency-cruiser parses through TypeScript's own API, and it doesn't support the API of TypeScript 7.0. On 7.0 it skips every `.ts` file and still exits 0. So the config throws if dependency-cruiser reports no TypeScript it can use.
- **`tsPreCompilationDeps: true`.** Without it, type-only imports go unchecked.
- **The `err` reporter in CI.** With the `json` reporter, dependency-cruiser exits 0 even when it finds breaks.

## Considered options

- **Application depending on Infrastructure:** rejected. Use cases would be tied to adapters, and testing them would mean mocking modules. Contracts plus a composition root let tests hand in fakes.
- **A message queue between steps:** rejected. drain is one process working on one story at a time, so a queue adds failure modes and buys nothing. Domain events already decouple the observers.
- **Effect, which sandcastle is written in:** rejected. Plain async TypeScript is easier for contributors to read and review, and sandcastle's Effect stays behind its promise-based API.
- **oxlint's `no-restricted-imports`**, which would need no extra tool: rejected. It matches the text of each import, not the file the import resolves to. With two overrides per layer it caught 25 of the 28 breaks. It can't see an import into a folder outside the layers, or a file outside every layer.
- **swc as dependency-cruiser's parser**, which works on TypeScript 7.0: rejected. It missed `import()` types, and it adds a native dependency just to read imports.
- **Sheriff, eslint-plugin-boundaries, or a script of our own:** rejected. Sheriff needs a TypeScript older than 7. eslint-plugin-boundaries needs ESLint, or oxlint's JS plugins, which are still alpha. A script would mean writing and testing our own import resolution, which dependency-cruiser already gets right.
