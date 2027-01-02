/** One image that drain built, and how long the build took. */
export type ImageBuild = {
  readonly image: string;
  readonly durationMs: number;
};
