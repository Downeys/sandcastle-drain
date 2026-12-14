import type { DrainFeatureResult } from "../../../application/drain-feature/types/drain-feature-result.ts";

type Output = { write(text: string): unknown };

/** The use cases the command line calls, and where it writes. */
export type CliContext = {
  readonly drainFeature: (feature: string) => Promise<DrainFeatureResult>;
  readonly stdout: Output;
  readonly stderr: Output;
};
