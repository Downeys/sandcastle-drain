/**
 * A target repo's Dockerfile that drain won't build, because its last stage
 * doesn't start from one of drain's base images.
 */
export type RefusedDockerfile = {
  readonly kind: "refused";
  /** The Dockerfile, from the repo's root. */
  readonly file: string;
  /** What its last stage starts from, or undefined if it has no stage. */
  readonly from: string | undefined;
};
