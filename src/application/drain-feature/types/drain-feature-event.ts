import type { DrainEvent } from "../../../domain/drains/drain-event/drain-event.ts";

/** What a drain reports as it goes, for Presentation, which can't import Domain. */
export type DrainFeatureEvent = DrainEvent;
