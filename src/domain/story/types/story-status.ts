import type { STORY_STATUSES } from "../constants/story-statuses.ts";

export type StoryStatus = (typeof STORY_STATUSES)[number];
