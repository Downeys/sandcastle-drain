/** Whether a line closes the fenced code that `fence`, its marker, opened. */
export function closesFence(line: string, fence: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length >= fence.length &&
    trimmed === fence.charAt(0).repeat(trimmed.length)
  );
}
