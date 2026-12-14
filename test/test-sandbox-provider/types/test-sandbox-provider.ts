import type { IsolatedSandboxProvider } from "@ai-hero/sandcastle";

/** A drain's temp root, and a sandbox provider for each of its stories. */
export type TestSandboxProvider = {
  /** The drain's temp root: `home/`, `tmp/`, and a folder per story in `s/`. */
  readonly root: string;
  /** The sandbox provider for one story, to pass to sandcastle's `createSandbox`. */
  forStory(story: string): IsolatedSandboxProvider;
};
