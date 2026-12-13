import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { expect, onTestFinished, test } from "vitest";

test("a test's home folder is a temp folder, not the host's", async () => {
  const temp = await realpath(tmpdir());
  const home = await realpath(homedir());

  expect(path.relative(temp, home)).not.toMatch(/^\.\.|^$/);
});

test("git in a test sees none of the host's global or system config", async () => {
  // Outside any repo, so git lists only system, global and command-line config.
  const outside = await realpath(await mkdtemp(path.join(tmpdir(), "drain-")));
  onTestFinished(() => rm(outside, { recursive: true, force: true }));

  const git = spawnSync("git", ["config", "--list", "--show-scope"], {
    cwd: outside,
    encoding: "utf8",
  });

  expect(git.stdout).toBe("");
});

test("no Claude or Anthropic variable of the host's reaches a test", () => {
  const names = Object.keys(process.env).filter((name) =>
    /^(CLAUDE|ANTHROPIC_)/i.test(name),
  );

  expect(names).toEqual([]);
});
