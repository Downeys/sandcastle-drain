import type { DrainFeatureEvent } from "../../../application/drain-feature/types/drain-feature-event.ts";
import type { DrainFeatureResult } from "../../../application/drain-feature/types/drain-feature-result.ts";

type Output = { write(text: string): unknown };

/** The use cases the command line calls, and where it writes. */
export type CliContext = {
  /** Drains a feature, handing each event to `onEvent` as it happens. */
  readonly drainFeature: (
    feature: string,
    onEvent: (event: DrainFeatureEvent) => void,
  ) => Promise<DrainFeatureResult>;
  readonly stdout: Output;
  readonly stderr: Output;
};
