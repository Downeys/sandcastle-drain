import type { RefusedDockerfile } from "./refused-dockerfile.ts";
import type { RepoImageName } from "./repo-image-name.ts";

/** The tags of the images that a target repo's sandbox image is made from. */
export type SandboxImageNames =
  | {
      readonly kind: "named";
      /**
       * The repo's key, in the names of the repo's Docker image, volume and
       * containers: its folder's name, then a hash of its path.
       */
      readonly key: string;
      /** drain's `node` image. */
      readonly node: string;
      /** drain's `jvm` image, which is built on the `node` image. */
      readonly jvm: string;
      /** The repo's own image, if it has a Dockerfile. */
      readonly repo: RepoImageName | undefined;
    }
  | RefusedDockerfile;
