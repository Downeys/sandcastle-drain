import { expect } from "vitest";

/**
 * Any text that holds this text. Runners word the details of a failure in
 * their own way.
 */
export const textContaining = (text: string): unknown =>
  expect.stringContaining(text);
