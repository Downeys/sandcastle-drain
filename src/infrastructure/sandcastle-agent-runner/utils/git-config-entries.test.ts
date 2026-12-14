import { expect, test } from "vitest";
import { gitConfigEntries } from "./git-config-entries.ts";

test("adds the first entries to an environment that has none", () => {
  expect(gitConfigEntries({ PATH: "/bin" }, { "am.keepcr": "true" })).toEqual({
    GIT_CONFIG_KEY_0: "am.keepcr",
    GIT_CONFIG_VALUE_0: "true",
    GIT_CONFIG_COUNT: "1",
  });
});

test("adds entries after the ones already there", () => {
  const env = {
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "core.pager",
    GIT_CONFIG_VALUE_0: "cat",
    GIT_CONFIG_KEY_1: "am.keepcr",
    GIT_CONFIG_VALUE_1: "false",
  };

  expect(gitConfigEntries(env, { "am.keepcr": "true" })).toEqual({
    GIT_CONFIG_KEY_2: "am.keepcr",
    GIT_CONFIG_VALUE_2: "true",
    GIT_CONFIG_COUNT: "3",
  });
});

test("adds nothing that's there already with the same value", () => {
  const env = { PATH: "/bin" };
  const added = gitConfigEntries(env, { "am.keepcr": "true" });

  expect(
    gitConfigEntries({ ...env, ...added }, { "am.keepcr": "true" }),
  ).toEqual({});
});

test.each(["two", "-1", "1.5"])(
  "refuses a GIT_CONFIG_COUNT of %j, as git does",
  (count) => {
    expect(() =>
      gitConfigEntries({ GIT_CONFIG_COUNT: count }, { "am.keepcr": "true" }),
    ).toThrow(`GIT_CONFIG_COUNT is ${JSON.stringify(count)}`);
  },
);
