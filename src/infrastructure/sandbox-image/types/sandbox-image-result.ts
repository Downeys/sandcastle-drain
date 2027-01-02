import type { ImageBuild } from "./image-build.ts";
import type { RefusedDockerfile } from "./refused-dockerfile.ts";

/** What became of building or finding a target repo's sandbox image. */
export type SandboxImageResult =
  | {
      readonly kind: "ready";
      /** The sandbox image's tag. */
      readonly image: string;
      /** Each image drain built on the way, in order: none if all were there. */
      readonly builds: readonly ImageBuild[];
    }
  | RefusedDockerfile
  | {
      readonly kind: "build-failed";
      /** The image whose build failed. */
      readonly image: string;
      /** The end of what Docker printed. */
      readonly output: string;
    };
