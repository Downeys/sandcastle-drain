/** The flags of an agent call: its switches, and its options' values. */
export type Flags = {
  readonly switches: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
};
