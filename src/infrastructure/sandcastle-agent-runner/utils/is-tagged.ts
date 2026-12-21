/**
 * Whether an error is one of these of sandcastle's. sandcastle doesn't export
 * its error classes, and each of its errors names its class in `_tag`.
 */
export function isTagged(
  error: unknown,
  tags: readonly string[],
): error is Error {
  if (!(error instanceof Error)) return false;
  const tag: unknown = Reflect.get(error, "_tag");
  return typeof tag === "string" && tags.includes(tag);
}
