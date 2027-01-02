import type { BaseImageName } from "./base-image-name.ts";

/** How a target repo's own image, from its `.sandcastle-drain/Dockerfile`, is named. */
export type RepoImageName = {
  /** The base image that the Dockerfile's last stage starts from. */
  readonly base: BaseImageName;
  /**
   * The image's tag, for the id of the base image it's built on, so that a
   * change to the Dockerfile or the base makes a new image.
   */
  readonly image: (baseId: string) => string;
};
