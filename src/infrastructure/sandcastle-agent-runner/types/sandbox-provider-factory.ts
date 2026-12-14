import type { IsolatedSandboxProvider } from "@ai-hero/sandcastle";

/**
 * Gives each story a sandbox provider of its own (ADR 0003). drain's Docker
 * provider arrives in stage 3, and tests hand in the test sandbox provider.
 */
export type SandboxProviderFactory = {
  readonly forStory: (story: string) => IsolatedSandboxProvider;
};
