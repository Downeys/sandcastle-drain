---
status: accepted
---

# Onion layers with one composition root

drain's core has to be testable without Docker, git or a model: that means the story pipeline, triage and scheduling. drain is also meant to be a model codebase. So the code is split into four layers with a strict inward dependency rule, and one composition root wires them together.

- **Domain** imports nothing outside itself. It holds the entities, value objects and domain events, plus the policies: triage, the fix-loop stop rule, re-review lens selection, and story scheduling.
- **Application** imports Domain. It holds the use cases and defines a port for everything they need from outside. A port is either:
  - a **repository**, one per aggregate root, each backed by a Domain entity, or
  - a **gateway**, for a capability with no entity behind it: agent runner, check runner, git, pull-request host, clock.
- **Infrastructure** imports Application's ports, Domain, and any library it needs, and implements the ports. It is the only layer that touches sandcastle, Docker, git, trackers or the file system.
- **Presentation** (the CLI) imports Application, plus terminal libraries such as commander.
- **`src/main.ts`**, the composition root, is the only file that imports every layer. It builds the adapters and hands them to the use cases.

Use cases call ports with plain `async`/`await`. Domain events announce what happened, such as a step starting, an agent call finishing or a finding being triaged. The ledger, the progress display and the logs subscribe to them, and the pipeline never waits on a subscriber.

CI fails any import that breaks the dependency rule. Test files follow the same direction, and may also import the test framework and the fakes. Spike 1 in [the rewrite plan](../rewrite-plan.md) picks the tool that enforces it.

## Considered options

- **Application depending on Infrastructure:** rejected. Use cases would be tied to adapters, and testing them would mean mocking modules. Ports plus a composition root let tests hand in fakes.
- **A message queue between steps:** rejected. drain is one process working on one story at a time, so a queue adds failure modes and buys nothing. Domain events already decouple the observers.
- **Effect, which sandcastle is written in:** rejected. Plain async TypeScript is easier for contributors to read and review, and sandcastle's Effect stays behind its promise-based API.
