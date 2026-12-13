// The flags the stub `claude` takes: the ones sandcastle's claudeCode() can
// build (@ai-hero/sandcastle 0.19). Claude Code rejects a flag it doesn't know,
// and so does the stub, so a test fails when drain passes one the stub doesn't
// handle. A story that needs another flag adds it here.

/** Flags that take no value. */
const SWITCHES: ReadonlySet<string> = new Set([
  "--print",
  "--verbose",
  "--dangerously-skip-permissions",
  "--fork-session",
]);

/** Flags that take the argument after them as their value. */
const OPTIONS: ReadonlySet<string> = new Set([
  "--permission-mode",
  "--output-format",
  "--model",
  "--effort",
  "--max-turns",
  "--max-budget-usd",
  "--resume",
  "--settings",
]);

export type Flags = {
  readonly switches: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
};

export type ParsedFlags =
  | { readonly kind: "flags"; readonly flags: Flags }
  | { readonly kind: "wrong"; readonly reason: string };

/**
 * Reads an agent call's command line. It must ask for printed stream-json,
 * as sandcastle always does, and hold no flag the stub doesn't know.
 */
export function parseFlags(args: readonly string[]): ParsedFlags {
  const switches = new Set<string>();
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (SWITCHES.has(arg)) {
      switches.add(arg);
    } else if (OPTIONS.has(arg)) {
      const value = args[index + 1];
      if (value === undefined) return wrong(`${arg} needs a value`);
      values.set(arg, value);
      index += 1;
    } else {
      return wrong(`unknown flag or argument ${JSON.stringify(arg)}`);
    }
  }

  for (const required of ["--print", "--verbose"]) {
    if (!switches.has(required)) return wrong(`${required} is required`);
  }
  const format = values.get("--output-format");
  if (format !== "stream-json") {
    return wrong(
      `--output-format must be stream-json, not ${format ?? "missing"}`,
    );
  }
  return { kind: "flags", flags: { switches, values } };
}

function wrong(reason: string): ParsedFlags {
  return { kind: "wrong", reason };
}
