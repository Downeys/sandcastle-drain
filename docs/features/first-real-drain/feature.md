---
title: First real drain
---

drain swaps the walking skeleton's stand-ins for the real thing ([rewrite plan](../../rewrite-plan.md), stage 3): Claude Code in place of the stub `claude`, and drain's Docker provider in place of the test sandbox provider ([ADR 0003](../../adr/0003-isolated-docker-sandbox-and-host-credentials.md)). `drain run <feature>` builds its sandbox image and starts one drain container. The self-test then proves that an agent call can reach no credential but the Claude token, and the stories run as they do in the walking skeleton. A drain whose Claude token stops working stops, and says how to renew it.

Tests still never reach a model. Docker tests run the stub `claude` inside the drain container, on Linux in CI. Only the first real drains, a checklist in the rewrite plan, run Claude Code: first in a throwaway TypeScript repo, then in a private TypeScript and Kotlin monorepo.

Not in this feature:

- **Stage 4:** the self-test's rule for a repo with no remote, or with a remote drain doesn't support, and everything else on stage 4's list.
- **Deferred in ADR 0003:** Claude Code's subprocess scrubbing, the seatbelt and bubblewrap sandboxes, an image registry, and bringing commits back as a git bundle.

These stories are built by hand, one pull request per story in number order, test-first with the `tdd` skill at the seams each story names. A story's pull request also sets its `status` to `drained`.
