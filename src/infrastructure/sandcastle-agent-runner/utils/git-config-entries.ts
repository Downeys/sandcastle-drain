/**
 * The variables that add git config `entries` to an environment through
 * `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>`, after
 * the entries already there (ADR 0003). Git reads these after every config
 * file, and every git that inherits the environment gets them. An entry
 * that's there already with the same value isn't added again.
 */
export function gitConfigEntries(
  env: Readonly<Record<string, string | undefined>>,
  entries: Readonly<Record<string, string>>,
): Record<string, string> {
  const countText = env["GIT_CONFIG_COUNT"] ?? "";
  // Git reads an empty count as 0, and refuses one that isn't a number.
  if (!/^\d*$/.test(countText)) {
    throw new Error(
      `GIT_CONFIG_COUNT is ${JSON.stringify(countText)}, which isn't a count of git config entries.`,
    );
  }
  const existing = Number(countText);
  const there = (key: string, value: string): boolean => {
    for (let index = 0; index < existing; index += 1) {
      if (
        env[`GIT_CONFIG_KEY_${index}`] === key &&
        env[`GIT_CONFIG_VALUE_${index}`] === value
      ) {
        return true;
      }
    }
    return false;
  };

  let count = existing;
  const added: Record<string, string> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (there(key, value)) continue;
    added[`GIT_CONFIG_KEY_${count}`] = key;
    added[`GIT_CONFIG_VALUE_${count}`] = value;
    count += 1;
  }
  if (Object.keys(added).length > 0) added["GIT_CONFIG_COUNT"] = String(count);
  return added;
}
