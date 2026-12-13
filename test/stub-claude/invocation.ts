/** One run of the stub `claude`, as it recorded it. */
export type Invocation = {
  /** The arguments the stub was given, without its own folder. */
  readonly args: readonly string[];
  /** The prompt it read from stdin. */
  readonly prompt: string;
  /** Its working folder. */
  readonly cwd: string;
  /** Its whole environment. */
  readonly env: Readonly<Record<string, string>>;
};

/** The file name of the invocation with this number, in the stub's `invocations/` folder. */
export const invocationFile = (number: number): string =>
  `${String(number).padStart(6, "0")}.json`;

/** Whether a file in the stub's `invocations/` folder is an invocation. */
export const isInvocationFile = (name: string): boolean =>
  /^\d{6}\.json$/.test(name);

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
