/** Whether a file in the stub's `invocations/` folder is an invocation. */
export const isInvocationFile = (name: string): boolean =>
  /^\d{6}\.json$/.test(name);
