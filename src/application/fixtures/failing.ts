/** A check run, as the fake check runner takes it, that fails. */
export function failing(exitCode: number, output: string) {
  return { exitCode, output } as const;
}
