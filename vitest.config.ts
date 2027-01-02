import { configDefaults, defineConfig } from "vitest/config";

// Tests that need Docker run only in the docker project: on Linux in CI, and
// locally through `npm run test:docker` (.claude/rules/testing.md).
const dockerTests = "**/*.docker.test.ts";

export default defineConfig({
  test: {
    // A passing run prints the reporter's output and nothing else, though
    // sandcastle logs to the console on every run (.claude/rules/testing.md).
    silent: "passed-only",
    projects: [
      {
        test: {
          name: "default",
          include: ["src/**/*.test.ts", "test/**/*.test.ts"],
          exclude: [...configDefaults.exclude, dockerTests],
          setupFiles: ["test/config/isolate-host.ts"],
        },
      },
      {
        test: {
          name: "docker",
          include: [`src/${dockerTests}`, `test/${dockerTests}`],
          // The Docker command keeps the host's Docker config, so it finds the
          // host's Docker.
          setupFiles: ["test/config/isolate-host.ts"],
        },
      },
    ],
  },
});
