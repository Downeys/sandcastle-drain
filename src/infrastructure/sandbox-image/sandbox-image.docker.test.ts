import { execFile } from "node:child_process";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import { sandboxImage } from "./sandbox-image.ts";
import { sandboxImageNames } from "./sandbox-image-names.ts";
import type { SandboxImageResult } from "./types/sandbox-image-result.ts";

const run = promisify(execFile);

/** A cold build pulls Node, three JDKs and Claude Code. */
const BUILD_TIMEOUT = 20 * 60_000;

/** A repo's Dockerfile that adds JDK 11, as README's "In your repo" shows. */
const JDK_11 = [
  "FROM eclipse-temurin:11-jdk AS jdk11",
  "FROM sandcastle-drain-jvm",
  "COPY --from=jdk11 /opt/java/openjdk /opt/java/11",
  "",
].join("\n");

// What an image holds, one `name=value` per line. pnpm comes through
// Corepack, which downloads it. No "${" in here: this is a JS template.
const PROBE = String.raw`
echo "user=$(id -un):$(id -gn) $(id -u):$(id -g)"
echo "node=$(node --version | cut -d. -f1)"
echo "corepack=$(corepack --version)"
echo "claude=$(claude --version)"
for tool in git flock ps curl gh bwrap socat; do echo "$tool=$(command -v "$tool")"; done
echo "certificates=$(test -s /etc/ssl/certs/ca-certificates.crt && echo yes)"
echo "npm cache=$(npm config get cache)"
echo "pnpm store=$(cd "$(mktemp -d)" && dirname "$(pnpm store path 2>/dev/null)")"
echo "COREPACK_HOME=$COREPACK_HOME"
echo "COREPACK_ENABLE_DOWNLOAD_PROMPT=$COREPACK_ENABLE_DOWNLOAD_PROMPT"
echo "GRADLE_USER_HOME=$GRADLE_USER_HOME"
echo "DISABLE_AUTOUPDATER=$DISABLE_AUTOUPDATER"
echo "owners=$(stat -c '%n %U:%G' /stories /home/agent/.cache /home/agent/.cache/drain | paste -sd,)"
echo "JAVA_HOME=$JAVA_HOME"
echo "java=$(command -v java)"
echo "LANG=$LANG"
for jdk in /opt/java/*/; do
  [ -d "$jdk" ] || continue
  echo "jdk $(basename "$jdk")=$("$jdk/bin/java" -version 2>&1 | head -1 | sed -E 's/.*version "([0-9]+).*/\1/')"
done
`;

/** What drain's node image holds, and so every sandbox image. */
const NODE_IMAGE_HOLDS = {
  user: "agent:agent 1000:1000",
  node: "v26",
  corepack: "0.37.0",
  claude: "2.1.358 (Claude Code)",
  git: "/usr/bin/git",
  flock: "/usr/bin/flock",
  ps: "/usr/bin/ps",
  curl: "/usr/bin/curl",
  gh: "",
  bwrap: "",
  socat: "",
  certificates: "yes",
  "npm cache": "/home/agent/.cache/drain/npm",
  "pnpm store": "/home/agent/.cache/drain/pnpm",
  COREPACK_HOME: "/home/agent/.cache/drain/corepack",
  COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
  GRADLE_USER_HOME: "/home/agent/.cache/drain/gradle",
  DISABLE_AUTOUPDATER: "1",
  owners:
    "/stories agent:agent,/home/agent/.cache agent:agent,/home/agent/.cache/drain agent:agent",
};

/** What drain's jvm image holds besides. */
const JVM_IMAGE_HOLDS = {
  ...NODE_IMAGE_HOLDS,
  JAVA_HOME: "/opt/java/17",
  java: "/opt/java/17/bin/java",
  LANG: "C.UTF-8",
  "jdk 17": "17",
  "jdk 21": "21",
  "jdk 25": "25",
};

const folders: string[] = [];
/**
 * The repos' own images that the tests made, which they remove. drain's base
 * images stay, as a drain leaves them.
 */
const repoImages = new Set<string>();

/** A repo folder, holding `.sandcastle-drain/Dockerfile` if one is given. */
async function repoWith(dockerfile?: string): Promise<string> {
  const repo = await realpath(
    await mkdtemp(path.join(tmpdir(), "drain-image-")),
  );
  folders.push(repo);
  if (dockerfile !== undefined) {
    await mkdir(path.join(repo, ".sandcastle-drain"));
    await writeFile(
      path.join(repo, ".sandcastle-drain", "Dockerfile"),
      dockerfile,
    );
  }
  return repo;
}

/** The sandbox image for a repo, and the images drain said it was building. */
async function sandboxImageOf(repo: string): Promise<{
  readonly result: SandboxImageResult;
  readonly building: readonly string[];
}> {
  const building: string[] = [];
  const result = await sandboxImage(repo, {
    onBuild: (image) => building.push(image),
  });
  if (
    result.kind === "ready" &&
    result.image.startsWith("sandcastle-drain-repo-")
  ) {
    repoImages.add(result.image);
  }
  return { result, building };
}

/** What an image holds, by PROBE's names. */
async function holdings(image: string): Promise<Record<string, string>> {
  const { stdout } = await run("docker", [
    "run",
    "--rm",
    image,
    "bash",
    "-c",
    PROBE,
  ]);
  return Object.fromEntries(
    stdout
      .trimEnd()
      .split("\n")
      .map((line) => {
        const at = line.indexOf("=");
        return [line.slice(0, at), line.slice(at + 1)];
      }),
  );
}

/** The tags of drain's base images. */
async function baseImages(): Promise<{
  readonly node: string;
  readonly jvm: string;
}> {
  const dockerfiles = new URL("./dockerfiles/", import.meta.url);
  const names = sandboxImageNames({
    dockerfiles: {
      node: await readFile(new URL("node.Dockerfile", dockerfiles), "utf8"),
      jvm: await readFile(new URL("jvm.Dockerfile", dockerfiles), "utf8"),
    },
    repo: { path: tmpdir(), dockerfile: undefined },
  });
  if (names.kind !== "named")
    throw new Error(`drain's images weren't named: ${names.kind}`);
  return names;
}

let repo = "";
let first: Awaited<ReturnType<typeof sandboxImageOf>>;

beforeAll(async () => {
  repo = await repoWith(JDK_11);
  first = await sandboxImageOf(repo);
}, BUILD_TIMEOUT);

afterAll(async () => {
  for (const image of repoImages) await run("docker", ["image", "rm", image]);
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

test("builds a repo's image on drain's base images, and says which image it's building and how long each build took", () => {
  const { result, building } = first;

  const { image, builds } =
    result.kind === "ready" ? result : { image: result.kind, builds: [] };
  expect(image).toMatch(
    /^sandcastle-drain-repo-drain-image-[a-z0-9]+-[0-9a-f]{8}:[0-9a-f]{12}$/,
  );
  expect(builds.map((build) => build.image)).toEqual(building);
  expect(building.at(-1)).toBe(image);
  for (const build of builds) expect(build.durationMs).toBeGreaterThan(0);
});

test("drain's node image holds Node 26, Corepack, Claude Code and the shell tools, for the agent user, with its caches on the cache volume, and no gh, bubblewrap or socat", async () => {
  const { node } = await baseImages();

  expect(await holdings(node)).toEqual({
    ...NODE_IMAGE_HOLDS,
    JAVA_HOME: "",
    java: "",
    LANG: "",
  });
});

test("drain's jvm image holds the node image's, and Temurin JDKs 17, 21 and 25, with 17 as JAVA_HOME and LANG C.UTF-8", async () => {
  const { jvm } = await baseImages();

  expect(await holdings(jvm)).toEqual(JVM_IMAGE_HOLDS);
});

test("a repo's image holds the jvm image's, and the JDK 11 its Dockerfile copies in", async () => {
  const image = first.result.kind === "ready" ? first.result.image : "";

  expect(await holdings(image)).toEqual({ ...JVM_IMAGE_HOLDS, "jdk 11": "11" });
});

test("builds nothing the second time, with nothing changed", async () => {
  const again = await sandboxImageOf(repo);

  expect(again).toEqual({
    result: {
      kind: "ready",
      image: first.result.kind === "ready" ? first.result.image : "",
      builds: [],
    },
    building: [],
  });
});

test("gives a repo with no Dockerfile of its own drain's node image", async () => {
  const { node } = await baseImages();

  const { result } = await sandboxImageOf(await repoWith());

  expect(result).toEqual({ kind: "ready", image: node, builds: [] });
});

test(
  "rebuilds only the repo's image when its Dockerfile changes, on the base this drain ships, whatever sandcastle-drain-jvm:latest named before",
  async () => {
    const { node } = await baseImages();
    await run("docker", ["tag", node, "sandcastle-drain-jvm:latest"]);
    await appendFile(
      path.join(repo, ".sandcastle-drain", "Dockerfile"),
      "# Changed\n",
    );

    const { result, building } = await sandboxImageOf(repo);

    const image = result.kind === "ready" ? result.image : "";
    expect(building).toEqual([image]);
    expect(image).not.toBe(
      first.result.kind === "ready" ? first.result.image : "",
    );
    expect(await holdings(image)).toMatchObject({
      "jdk 11": "11",
      "jdk 17": "17",
    });
  },
  BUILD_TIMEOUT,
);

test("refuses a repo's Dockerfile whose last stage doesn't start from a base image, and names the file", async () => {
  const { result, building } = await sandboxImageOf(
    await repoWith("FROM debian:trixie-slim\n"),
  );

  expect(result).toEqual({
    kind: "refused",
    file: ".sandcastle-drain/Dockerfile",
    from: "debian:trixie-slim",
  });
  expect(building).toEqual([]);
});

test("names the image whose build failed, and gives the end of Docker's output", async () => {
  const broken = await repoWith(
    'FROM sandcastle-drain-node\nRUN echo "drain-test: this build breaks" && exit 3\n',
  );

  const { result, building } = await sandboxImageOf(broken);

  expect(building).toHaveLength(1);
  expect(building[0]).toMatch(/^sandcastle-drain-repo-/);
  expect(result).toMatchObject({ kind: "build-failed", image: building[0] });
  expect(result.kind === "build-failed" ? result.output : "").toContain(
    "drain-test: this build breaks",
  );
});
