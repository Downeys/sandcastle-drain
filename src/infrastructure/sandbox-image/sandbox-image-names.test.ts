import { expect, test } from "vitest";
import { sandboxImageNames } from "./sandbox-image-names.ts";

// Stand-ins for drain's own Dockerfiles. The hashes in these tests come from
// sha256sum, not from the code under test.
const NODE = "FROM node:26-trixie-slim\n";
const JVM = "ARG NODE_IMAGE\nFROM ${NODE_IMAGE}\n";

// Docker's grammar for a name's path component, and its longest name
// (github.com/distribution/reference).
const DOCKER_NAME = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/;
const DOCKER_NAME_LENGTH = 255;

/** The names for a repo, by default one at /home/ada/shop with no Dockerfile. */
function namesOf({
  dockerfiles = { node: NODE, jvm: JVM },
  path = "/home/ada/shop",
  dockerfile,
}: {
  readonly dockerfiles?: { readonly node: string; readonly jvm: string };
  readonly path?: string;
  readonly dockerfile?: string;
} = {}) {
  return sandboxImageNames({ dockerfiles, repo: { path, dockerfile } });
}

/** The jvm image's tag, for drain's Dockerfiles. */
function jvmOf(dockerfiles: { readonly node: string; readonly jvm: string }) {
  const names = namesOf({ dockerfiles });
  return names.kind === "named" ? names.jvm : names.kind;
}

/** The repo's image's tag, for its Dockerfile and its base image's id. */
function repoImageOf(
  dockerfile: string,
  baseId: string,
  path = "/home/ada/shop",
) {
  const names = namesOf({ path, dockerfile });
  return names.kind === "named" ? names.repo?.image(baseId) : names.kind;
}

test("names the node image for the first 12 hex digits of its Dockerfile's sha256", () => {
  const names = namesOf();

  expect(names).toMatchObject({
    kind: "named",
    node: "sandcastle-drain-node:cb61c0d51e0c",
  });
});

test("names the jvm image for a hash of its Dockerfile and the node image's, since it's built on the node image", () => {
  const jvm = jvmOf({ node: NODE, jvm: JVM });

  expect(jvm).toMatch(/^sandcastle-drain-jvm:[0-9a-f]{12}$/);
  expect(jvmOf({ node: `${NODE}RUN true\n`, jvm: JVM })).not.toBe(jvm);
  expect(jvmOf({ node: NODE, jvm: `${JVM}RUN true\n` })).not.toBe(jvm);
});

test.each([
  ["/home/ada/My_Repo.v2", "my-repo-v2-42d965c5"],
  ["/home/ada/_tools", "-tools-efa05428"],
  // The folder's name is cut to 64 characters.
  [`/srv/${"a".repeat(100)}`, `${"a".repeat(64)}-34fec0fe`],
])(
  "keys the repo in %s by its folder's name, lowercased with every character but a-z and 0-9 made a -, then the first 8 hex digits of its path's sha256",
  (path, key) => {
    const names = namesOf({ path });

    expect(names).toMatchObject({ key });
  },
);

test("gives a repo with no Dockerfile of its own no image of its own", () => {
  const names = namesOf();

  expect(names).toMatchObject({ kind: "named", repo: undefined });
});

test("names a repo's own image for its key, and tags it for a hash of its Dockerfile and its base image's id", () => {
  const dockerfile = "FROM sandcastle-drain-jvm\nRUN true\n";

  const image = repoImageOf(dockerfile, "sha256:1111");

  expect(image).toMatch(
    /^sandcastle-drain-repo-shop-[0-9a-f]{8}:[0-9a-f]{12}$/,
  );
  expect(repoImageOf(dockerfile, "sha256:2222")).not.toBe(image);
  expect(repoImageOf(`${dockerfile}RUN false\n`, "sha256:1111")).not.toBe(
    image,
  );
});

test.each([
  "/home/ada/_tools",
  "/home/ada/a..b",
  "/home/ada/x_-y",
  "/home/ada/Ünïcødé 🚀",
  "/",
  `/home/ada/${"a".repeat(255)}`,
])("names the image of a repo in %j as Docker allows", (path) => {
  const image = repoImageOf("FROM sandcastle-drain-node\n", "sha256:1", path);
  const [name = "", tag = ""] = (image ?? "").split(":");

  expect(name).toMatch(DOCKER_NAME);
  expect(name.length).toBeLessThanOrEqual(DOCKER_NAME_LENGTH);
  expect(tag).toMatch(/^[0-9a-f]{12}$/);
});

test.each([
  [
    "a last stage after others",
    "FROM eclipse-temurin:11-jdk AS jdk11\nFROM sandcastle-drain-jvm\nCOPY --from=jdk11 /opt/java/openjdk /opt/java/11\n",
    "jvm",
  ],
  ["a stage's name", "FROM sandcastle-drain-node AS sandbox\n", "node"],
  ["the latest tag", "FROM sandcastle-drain-jvm:latest\n", "jvm"],
  ["a lowercase instruction", "  from   sandcastle-drain-node\n", "node"],
  ["CRLF line ends", "FROM sandcastle-drain-jvm\r\nRUN true\r\n", "jvm"],
  [
    "a continued FROM line",
    "FROM \\\n  sandcastle-drain-jvm \\\n  AS sandbox\n",
    "jvm",
  ],
  [
    "a comment line after the FROM",
    "FROM sandcastle-drain-node\n# FROM debian:trixie\nRUN true\n",
    "node",
  ],
  [
    "a FROM continued from a RUN, which is no instruction",
    "FROM sandcastle-drain-jvm\nRUN echo \\\nFROM debian:trixie\n",
    "jvm",
  ],
  [
    "another escape character",
    "# escape=`\nFROM sandcastle-drain-node\nRUN echo `\nFROM debian:trixie\n",
    "node",
  ],
])("finds the base image of a Dockerfile with %s", (_, dockerfile, base) => {
  const names = namesOf({ dockerfile });

  expect(names).toMatchObject({ kind: "named", repo: { base } });
});

test.each([
  [
    "starts from another image",
    "FROM sandcastle-drain-jvm AS base\nFROM debian:trixie\n",
    "debian:trixie",
  ],
  [
    "starts from a stage built on a base image",
    "FROM sandcastle-drain-jvm AS base\nRUN true\nFROM base\n",
    "base",
  ],
  [
    "names a base image's tag other than latest",
    "FROM sandcastle-drain-node:cb61c0d51e0c\n",
    "sandcastle-drain-node:cb61c0d51e0c",
  ],
  [
    "names a platform",
    "FROM --platform=linux/amd64 sandcastle-drain-node\n",
    "--platform=linux/amd64 sandcastle-drain-node",
  ],
  ["has no FROM at all", "# Nothing yet\n", undefined],
])(
  "refuses a Dockerfile whose last stage %s, and names the file",
  (_, dockerfile, from) => {
    const names = namesOf({ dockerfile });

    expect(names).toEqual({
      kind: "refused",
      file: ".sandcastle-drain/Dockerfile",
      from,
    });
  },
);
