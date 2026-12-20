/** A command the target repo configures to verify its code (GLOSSARY.md). */
export type Check = {
  /**
   * The check's name, unique in its check tier: letters, digits, `.`, `_`
   * and `-`, starting with a letter or digit, so it's safe in a file's name.
   */
  readonly name: string;
  /** The shell command, which passes when it exits 0. */
  readonly command: string;
};
