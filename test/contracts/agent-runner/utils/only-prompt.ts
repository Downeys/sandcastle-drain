import { expect } from "vitest";
import type { StubClaude } from "../../../stub-claude/types/stub-claude.ts";

/** The prompt of the one agent call the stub answered. */
export async function onlyPrompt(stub: StubClaude): Promise<string> {
  const invocations = await stub.invocations();
  expect(invocations).toHaveLength(1);
  return invocations[0]?.prompt ?? "";
}
