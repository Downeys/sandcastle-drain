/**
 * The file, in the sandbox's git dir, where drain's clean-tree wrapper saves
 * what an agent left uncommitted, until the runner collects it into the story
 * run's logs. The git dir is outside the working tree, and it doesn't depend
 * on how the sandbox provider lays out its folders.
 */
export const LEFTOVERS_FILE = "drain-uncommitted.patch";
