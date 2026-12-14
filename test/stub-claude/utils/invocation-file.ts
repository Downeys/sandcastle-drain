/** The file name of the invocation with this number, in the stub's `invocations/` folder. */
export const invocationFile = (number: number): string =>
  `${String(number).padStart(6, "0")}.json`;
