import { spawn } from "node:child_process";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { isMissing } from "../utils/is-missing.ts";
import { REPO_DOCKERFILE } from "./constants/repo-dockerfile.ts";
import { sandboxImageNames } from "./sandbox-image-names.ts";
import type { ImageBuild } from "./types/image-build.ts";
import type { SandboxImageResult } from "./types/sandbox-image-result.ts";

/** drain's own Dockerfiles, which the build copies into dist/. */
const DOCKERFILES = new URL("./dockerfiles/", import.meta.url);

/** How many of Docker's last lines a failed build gives. */
const OUTPUT_LINES = 40;

/**
 * Builds or finds the sandbox image of the target repo at `root` (ADR 0003):
 * the repo's own image if it has a `.sandcastle-drain/Dockerfile`, and
 * otherwise drain's `node` image. It builds an image, and the base images it
 * needs first, only when the image's tag is missing, and calls `onBuild` as
 * each build starts.
 */
export async function sandboxImage(
  root: string,
  { onBuild = () => {} }: { readonly onBuild?: (image: string) => void } = {},
): Promise<SandboxImageResult> {
  const [node, jvm, dockerfile, repo] = await Promise.all([
    readFile(new URL("node.Dockerfile", DOCKERFILES), "utf8"),
    readFile(new URL("jvm.Dockerfile", DOCKERFILES), "utf8"),
    readIfThere(path.join(root, REPO_DOCKERFILE)),
    realpath(root),
  ]);
  const names = sandboxImageNames({
    dockerfiles: { node, jvm },
    repo: { path: repo, dockerfile },
  });
  if (names.kind === "refused") return names;

  const builds: ImageBuild[] = [];
  /** Builds `image`, and gives the failure if the build fails. */
  const build = async (
    image: string,
    args: readonly string[],
    input?: string,
  ): Promise<SandboxImageResult | undefined> => {
    onBuild(image);
    const started = performance.now();
    const built = await docker(["build", "--tag", image, ...args], input);
    if (built.exitCode !== 0) {
      const lines = built.output.trimEnd().split("\n");
      return {
        kind: "build-failed",
        image,
        output: lines.slice(-OUTPUT_LINES).join("\n"),
      };
    }
    builds.push({ image, durationMs: performance.now() - started });
    return undefined;
  };

  if (await isMissingImage(names.node)) {
    const failed = await build(names.node, ["-"], node);
    if (failed !== undefined) return failed;
  }
  if (names.repo === undefined) {
    return { kind: "ready", image: names.node, builds };
  }

  const { base } = names.repo;
  if (base === "jvm" && (await isMissingImage(names.jvm))) {
    const args = ["--build-arg", `NODE_IMAGE=${names.node}`, "-"];
    const failed = await build(names.jvm, args, jvm);
    if (failed !== undefined) return failed;
  }
  const baseImage = base === "jvm" ? names.jvm : names.node;
  const baseId = await idOf(baseImage);
  if (baseId === undefined) {
    throw new Error(
      `Docker has no image ${baseImage}, which drain just built.`,
    );
  }
  const image = names.repo.image(baseId);
  if (await isMissingImage(image)) {
    // The repo's Dockerfile starts its last stage from the base's name, so
    // that name must point at the base this drain ships (ADR 0003).
    await mustSucceed(["tag", baseImage, `sandcastle-drain-${base}:latest`]);
    const context = path.join(root, path.dirname(REPO_DOCKERFILE));
    const failed = await build(image, [context]);
    if (failed !== undefined) return failed;
  }
  return { kind: "ready", image, builds };
}

async function isMissingImage(image: string): Promise<boolean> {
  return (await idOf(image)) === undefined;
}

/** A file's text, or undefined if it isn't there. */
async function readIfThere(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

/** An image's id, or undefined if Docker has no image by that name. */
async function idOf(image: string): Promise<string | undefined> {
  const { stdout } = await mustSucceed([
    "image",
    "ls",
    "--no-trunc",
    "--quiet",
    image,
  ]);
  const [id = ""] = stdout.trim().split("\n");
  return id === "" ? undefined : id;
}

/** Runs the `docker` command, and throws if it fails. */
async function mustSucceed(
  args: readonly string[],
): Promise<{ readonly stdout: string }> {
  const result = await docker(args);
  if (result.exitCode !== 0) {
    throw new Error(
      `docker ${args.join(" ")} failed (exit ${result.exitCode}):\n${result.output.trimEnd()}`,
    );
  }
  return result;
}

/**
 * Runs the `docker` command without a shell, with `input` on its stdin. Its
 * output holds what it printed on stdout and stderr, in the order it came.
 */
function docker(
  args: readonly string[],
  input = "",
): Promise<{
  readonly exitCode: number;
  readonly stdout: string;
  readonly output: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      // Plain build output, as BuildKit prints it without a terminal, and no
      // hints after it. The classic builder reads neither.
      env: {
        ...process.env,
        BUILDKIT_PROGRESS: "plain",
        DOCKER_CLI_HINTS: "false",
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const stdout: Buffer[] = [];
    const output: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => {
      stdout.push(chunk);
      output.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => output.push(chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({
        exitCode: code ?? -1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        output: Buffer.concat(output).toString("utf8"),
      }),
    );
    child.stdin.on("error", () => {
      // Docker may exit before it reads all of its stdin.
    });
    child.stdin.end(input);
  });
}
