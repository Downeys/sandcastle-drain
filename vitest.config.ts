import { configDefaults, defineConfig } from "vitest/config";

// Tests that need Docker run only in the docker project: on Linux in CI, and
// locally through `npm run test:docker` (.claude/rules/testing.md).
const dockerTests = "**/*.docker.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "default",
          include: ["src/**/*.test.ts", "test/**/*.test.ts"],
          exclude: [...configDefaults.exclude, dockerTests],
        },
      },
      {
        test: {
          name: "docker",
          include: [`src/${dockerTests}`, `test/${dockerTests}`],
        },
      },
    ],
  },
});
