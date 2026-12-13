// vitest runs this before every test file in the default project. Nothing a test
// runs reads or writes the host's own git or Claude configuration: not the
// test's own git, and not the git that sandcastle runs on the host
// (docs/features/walking-skeleton/01-stub-claude.md).
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

// Git's own variables (GIT_DIR from a hook, say), the XDG folders where git
// also looks for config, and anything Claude Code or Anthropic set.
const HOST_VARIABLES = /^(GIT_|XDG_|CLAUDE|ANTHROPIC_)/i;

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
});

afterAll(() =>
  rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
);
