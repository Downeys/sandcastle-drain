// vitest runs this before every test file, Docker tests too. Nothing a test
// runs reads or writes the host's own git or Claude configuration: not the
// test's own git, and not the git that sandcastle runs on the host
// (docs/features/walking-skeleton/01-stub-claude.md). No test sees the host's
// Claude token (docs/features/first-real-drain/01-sandbox-images.md).
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

// Git's own variables (GIT_DIR from a hook, say), the XDG folders where git
// also looks for config, and anything Claude Code or Anthropic set.
const HOST_VARIABLES = /^(GIT_|XDG_|CLAUDE|ANTHROPIC_)/i;

// The Docker command finds its contexts, such as Docker Desktop's or Colima's,
// in ~/.docker, so it keeps the host's from before HOME moves.
const dockerConfig =
  process.env["DOCKER_CONFIG"] ?? path.join(homedir(), ".docker");

const home = await realpath(await mkdtemp(path.join(tmpdir(), "drain-home-")));
const gitconfig = path.join(home, ".gitconfig");
await writeFile(gitconfig, "");

for (const name of Object.keys(process.env)) {
  if (HOST_VARIABLES.test(name)) Reflect.deleteProperty(process.env, name);
}
Object.assign(process.env, {
  // os.homedir() reads HOME on macOS and Linux, and USERPROFILE on Windows.
  HOME: home,
  USERPROFILE: home,
  GIT_CONFIG_GLOBAL: gitconfig,
  // Git for Windows' system config sets core.autocrlf, a credential helper
  // and an LFS filter.
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  DOCKER_CONFIG: dockerConfig,
  // A Claude token that reaches nothing, for the tests that check where the
  // token goes.
  CLAUDE_CODE_OAUTH_TOKEN: "drain-test-fake-claude-token",
});

afterAll(() =>
  rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
);
