import type { Invocation } from "../types/invocation.ts";

/** Reads an invocation the stub recorded. */
export function parseInvocation(text: string): Invocation {
  const value: unknown = JSON.parse(text);
  if (!isInvocation(value)) {
    throw new Error(`The stub recorded no invocation here: ${text}`);
  }
  return value;
}

function isInvocation(value: unknown): value is Invocation {
  return (
    typeof value === "object" &&
    value !== null &&
    "args" in value &&
    Array.isArray(value.args) &&
    "prompt" in value &&
    typeof value.prompt === "string" &&
    "cwd" in value &&
    typeof value.cwd === "string" &&
    "env" in value &&
    typeof value.env === "object" &&
    value.env !== null
  );
}
