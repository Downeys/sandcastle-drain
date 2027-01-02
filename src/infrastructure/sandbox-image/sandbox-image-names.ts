import { createHash } from "node:crypto";
import path from "node:path";
import { REPO_DOCKERFILE } from "./constants/repo-dockerfile.ts";
import type { BaseImageName } from "./types/base-image-name.ts";
import type { SandboxImageNames } from "./types/sandbox-image-names.ts";

/**
 * The most characters of a repo's folder's name that its key keeps. An image's
 * name can't run past 255 characters.
 */
const KEY_NAME_LENGTH = 64;

/**
 * What a repo's Dockerfile may start its last stage from: one of drain's base
 * images, untagged or tagged `latest`, as drain tags the base it builds on
 * (ADR 0003).
 */
const BASE_IMAGES: ReadonlyMap<string, BaseImageName> = new Map([
  ["sandcastle-drain-node", "node"],
  ["sandcastle-drain-node:latest", "node"],
  ["sandcastle-drain-jvm", "jvm"],
  ["sandcastle-drain-jvm:latest", "jvm"],
]);

/** A parser directive, such as `# escape=\``, which only the top lines hold. */
const DIRECTIVE = /^\s*#\s*([a-z]+)\s*=\s*(\S+)\s*$/iu;

/**
 * Names drain's base images and a target repo's own image, as drain tags them
 * (ADR 0003), or refuses the repo's Dockerfile if its last stage doesn't start
 * from a base image. `repo.path` is the repo's real path.
 */
export function sandboxImageNames({
  dockerfiles,
  repo,
}: {
  readonly dockerfiles: { readonly node: string; readonly jvm: string };
  readonly repo: {
    readonly path: string;
    readonly dockerfile: string | undefined;
  };
}): SandboxImageNames {
  const node = `sandcastle-drain-node:${hashOf(dockerfiles.node)}`;
  const named = {
    kind: "named",
    key: keyOf(repo.path),
    node,
    // The jvm image is built on the node image, so a change to either
    // Dockerfile makes a new jvm image.
    jvm: `sandcastle-drain-jvm:${hashOf(dockerfiles.jvm, node)}`,
  } as const;
  const { dockerfile } = repo;
  if (dockerfile === undefined) return { ...named, repo: undefined };
  const from = lastStageFrom(dockerfile);
  const base = from === undefined ? undefined : BASE_IMAGES.get(from);
  if (base === undefined) {
    return { kind: "refused", file: REPO_DOCKERFILE, from };
  }
  return {
    ...named,
    repo: {
      base,
      image: (baseId) =>
        `sandcastle-drain-repo-${named.key}:${hashOf(dockerfile, baseId)}`,
    },
  };
}

/**
 * What a Dockerfile's last stage starts from: its `FROM` instruction's
 * arguments, without the stage's name, or undefined if it has no `FROM`.
 */
function lastStageFrom(dockerfile: string): string | undefined {
  const from = instructionsOf(dockerfile).findLast(
    ([instruction]) => instruction?.toUpperCase() === "FROM",
  );
  if (from === undefined) return undefined;
  const [, ...args] = from;
  const named = args.length >= 2 && args.at(-2)?.toUpperCase() === "AS";
  return (named ? args.slice(0, -2) : args).join(" ");
}

/**
 * A Dockerfile's instructions, each split into words, as Docker reads them:
 * after the parser directives at the top, without comment lines, and with
 * each line that ends in the escape character joined to the next.
 */
function instructionsOf(dockerfile: string): readonly string[][] {
  const lines = dockerfile.split(/\r?\n/u);
  const directives = lines.findIndex((line) => !DIRECTIVE.test(line));
  const escape =
    lines
      .slice(0, directives === -1 ? lines.length : directives)
      .map((line) => DIRECTIVE.exec(line))
      .find((match) => match?.[1]?.toLowerCase() === "escape")?.[2] ?? "\\";
  const instructions: string[][] = [];
  let pending = "";
  for (const line of lines) {
    if (/^\s*#/u.test(line)) continue;
    const trimmed = line.trimEnd();
    if (trimmed.endsWith(escape)) {
      pending += `${trimmed.slice(0, -escape.length)} `;
      continue;
    }
    const words = `${pending}${line}`.trim().split(/\s+/u).filter(Boolean);
    pending = "";
    if (words.length > 0) instructions.push(words);
  }
  return instructions;
}

/**
 * A repo's key: its folder's name, lowercased, with every character but a-z
 * and 0-9 made a `-`, then `-` and a hash of its path. Docker allows
 * `.` and `_` in a name only between letters or digits, and `-` anywhere but
 * first, which the key never is.
 */
function keyOf(repo: string): string {
  const name = path
    .basename(repo)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, "-")
    .slice(0, KEY_NAME_LENGTH);
  const hash = createHash("sha256").update(repo).digest("hex").slice(0, 8);
  return `${name}-${hash}`;
}

/**
 * The first 12 hex digits of the sha256 of `parts`, kept apart by NULs, which
 * no Dockerfile or image name holds.
 */
function hashOf(...parts: readonly string[]): string {
  return createHash("sha256")
    .update(parts.join("\0"))
    .digest("hex")
    .slice(0, 12);
}
