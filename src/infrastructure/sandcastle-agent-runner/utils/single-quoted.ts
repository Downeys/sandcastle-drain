/** A value as one sh word, which the shell takes as it is. */
export function singleQuoted(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}
