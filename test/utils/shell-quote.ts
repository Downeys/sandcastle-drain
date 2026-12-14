/** Quotes a value as one word for a POSIX shell. */
export const shellQuote = (value: string): string =>
  `'${value.replaceAll("'", String.raw`'\''`)}'`;
