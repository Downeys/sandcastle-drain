// The ConfigSource contract's suite (.claude/rules/testing.md): every config
// source gives back the config a target repo sets.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { stringify } from "yaml";
import type { ConfigSource } from "../../../src/application/contracts/config-source/config-source.ts";
import { FakeConfigSource } from "../../../src/application/contracts/config-source/fakes/fake-config-source.ts";
import type { Config } from "../../../src/domain/config/config.ts";
import type { StepSettings } from "../../../src/domain/step-settings/step-settings.ts";
import type { Effort } from "../../../src/domain/step-settings/types/effort.ts";
import { YamlConfigSource } from "../../../src/infrastructure/yaml-config-source/yaml-config-source.ts";
import { tempFolder } from "../../utils/temp-folder.ts";

type Implementation = {
  readonly name: string;
  readonly arrange: (config: Config) => Promise<ConfigSource>;
};

const implementations: readonly Implementation[] = [
  {
    name: "FakeConfigSource",
    arrange: async (config) => new FakeConfigSource({ kind: "read", config }),
  },
  {
    name: "YamlConfigSource",
    arrange: async (config) => {
      const { lenses, ...steps } = config.steps;
      return configSourceWith(stringify({ steps: { ...steps, ...lenses } }));
    },
  },
];

/** A config that sets every setting of every step, none to its default. */
const everySetting: Config = {
  steps: {
    implementer: {
      model: "claude-sonnet-5-5",
      effort: "max",
      maxTurns: 150,
      maxBudgetUsd: 12.5,
      compactAt: 300_000,
    },
    fixer: {
      model: "claude-haiku-5-5",
      effort: "low",
      maxTurns: 40,
      maxBudgetUsd: 2,
      compactAt: 150_000,
    },
    polisher: {
      model: "claude-sonnet-5-5",
      effort: "medium",
      maxTurns: 60,
      maxBudgetUsd: 3.25,
      compactAt: 250_000,
    },
    lenses: {
      completeness: {
        model: "claude-sonnet-5-5",
        effort: "xhigh",
        maxTurns: 30,
        maxBudgetUsd: 1,
        compactAt: 120_000,
      },
      conventions: {
        model: "claude-haiku-5-5",
        effort: "medium",
        maxTurns: 20,
        maxBudgetUsd: 0.5,
        compactAt: 110_000,
      },
      security: {
        model: "claude-fable-5-2",
        effort: "xhigh",
        maxTurns: 80,
        maxBudgetUsd: 8,
        compactAt: 400_000,
      },
      "ui-ux": {
        model: "claude-sonnet-5-5",
        effort: "low",
        maxTurns: 25,
        maxBudgetUsd: 0.75,
        compactAt: 100_000,
      },
    },
  },
};

describe.each(implementations)("$name", ({ arrange }) => {
  test("reads back the config it was given", async () => {
    const source = await arrange(everySetting);

    expect(await source.read()).toEqual({
      kind: "read",
      config: everySetting,
    });
  });
});

describe("YamlConfigSource, at the edge", () => {
  /** The defaults of ADR 0004 and ADR 0007, as the story gives them. */
  const defaults: Config = {
    steps: {
      implementer: opus("xhigh"),
      fixer: opus("high"),
      polisher: opus("high"),
      lenses: {
        completeness: opus("high"),
        conventions: opus("high"),
        security: opus("max"),
        "ui-ux": opus("high"),
      },
    },
  };

  test("gives the defaults when the target repo has no config file", async () => {
    const source = new YamlConfigSource({
      root: await tempFolder("drain-config-"),
    });

    expect(await source.read()).toEqual({ kind: "read", config: defaults });
  });

  test("gives the defaults when .sandcastle-drain is a file, not a folder", async () => {
    const root = await tempFolder("drain-config-");
    await writeFile(path.join(root, ".sandcastle-drain"), "");

    expect(await new YamlConfigSource({ root }).read()).toEqual({
      kind: "read",
      config: defaults,
    });
  });

  test.each([
    ["an empty file", ""],
    ["a file of comments", "# Set each step's settings here.\n"],
    ["steps with no value", "steps:\n"],
    ["a step with no value", "steps:\n  implementer:\n  security:\n"],
  ])("gives the defaults for %s", async (_, text) => {
    expect(await (await configSourceWith(text)).read()).toEqual({
      kind: "read",
      config: defaults,
    });
  });

  test("changes only the settings a file sets, and every other step keeps its defaults", async () => {
    const source = await configSourceWith(
      "steps:\n  implementer:\n    maxTurns: 150\n  security:\n    effort: xhigh\n",
    );

    expect(await source.read()).toEqual({
      kind: "read",
      config: {
        steps: {
          ...defaults.steps,
          implementer: { ...opus("xhigh"), maxTurns: 150 },
          lenses: { ...defaults.steps.lenses, security: opus("xhigh") },
        },
      },
    });
  });

  test("takes a compactAt of 100000 tokens, the smallest Claude Code honours", async () => {
    const source = await configSourceWith(
      "steps:\n  fixer:\n    compactAt: 100000\n",
    );

    expect(await source.read()).toMatchObject({
      kind: "read",
      config: { steps: { fixer: { compactAt: 100_000 } } },
    });
  });

  test.each([
    [
      "an effort it doesn't know",
      "steps:\n  security:\n    effort: extreme\n",
      'steps.security.effort is "extreme", which isn\'t one of low, medium, high, xhigh, max',
    ],
    [
      "a compactAt under 100000 tokens",
      "steps:\n  implementer:\n    compactAt: 99999\n",
      "steps.implementer.compactAt is 99999, but Claude Code ignores a compactAt under 100000 tokens",
    ],
    [
      "a compactAt that isn't a whole number",
      "steps:\n  implementer:\n    compactAt: 150000.5\n",
      "steps.implementer.compactAt must be a whole number of tokens",
    ],
    [
      "a compactAt that isn't a number",
      "steps:\n  implementer:\n    compactAt: 200k\n",
      "steps.implementer.compactAt must be a whole number of tokens",
    ],
    [
      "a maxTurns of 0",
      "steps:\n  implementer:\n    maxTurns: 0\n",
      "steps.implementer.maxTurns must be a whole number above 0",
    ],
    [
      "a maxTurns that isn't a whole number",
      "steps:\n  fixer:\n    maxTurns: 2.5\n",
      "steps.fixer.maxTurns must be a whole number above 0",
    ],
    [
      "a maxBudgetUsd of 0",
      "steps:\n  implementer:\n    maxBudgetUsd: 0\n",
      "steps.implementer.maxBudgetUsd must be a number of US dollars above 0",
    ],
    [
      "a maxBudgetUsd with a dollar sign",
      "steps:\n  polisher:\n    maxBudgetUsd: $5\n",
      "steps.polisher.maxBudgetUsd must be a number of US dollars above 0",
    ],
    [
      "an endless maxBudgetUsd",
      "steps:\n  polisher:\n    maxBudgetUsd: .inf\n",
      "steps.polisher.maxBudgetUsd must be a number of US dollars above 0",
    ],
    [
      "a model that isn't text",
      "steps:\n  implementer:\n    model: 5\n",
      "steps.implementer.model must be a model's name, such as claude-opus-5-5",
    ],
    [
      "a model with a space",
      "steps:\n  implementer:\n    model: claude opus\n",
      "steps.implementer.model must be a model's name, such as claude-opus-5-5",
    ],
    [
      "a setting with no value",
      "steps:\n  implementer:\n    maxTurns:\n",
      "steps.implementer.maxTurns has no value. Leave it out to use the default",
    ],
    [
      "a step it doesn't know",
      "steps:\n  reviewer:\n    effort: high\n",
      'steps has an unknown step "reviewer". The steps are implementer, fixer, polisher, completeness, conventions, security and ui-ux',
    ],
    [
      "steps it doesn't know",
      "steps:\n  reviewer: {}\n  tester: {}\n",
      'steps has unknown steps "reviewer", "tester". The steps are implementer, fixer, polisher, completeness, conventions, security and ui-ux',
    ],
    [
      "a setting it doesn't know",
      "steps:\n  implementer:\n    efort: max\n",
      'steps.implementer has an unknown key "efort"',
    ],
    [
      "settings it doesn't know",
      "steps:\n  implementer:\n    efort: max\n    turns: 9\n",
      'steps.implementer has unknown keys "efort", "turns"',
    ],
    [
      "a step that isn't a map",
      "steps:\n  implementer: xhigh\n",
      "steps.implementer must be a map of settings, such as effort",
    ],
    [
      "steps that aren't a map",
      "steps:\n  - implementer\n",
      "steps must be a map from each step to its settings",
    ],
    [
      "a top-level key it doesn't know",
      "checks:\n  fast: npm test\n",
      'has an unknown key "checks"',
    ],
    [
      "a file that isn't a map",
      "- steps\n",
      "must be a map of settings, such as steps",
    ],
    [
      "a file of text",
      "Opus everywhere, please.\n",
      "must be a map of settings, such as steps",
    ],
  ])("refuses %s, and says why", async (_, text, reason) => {
    expect(await (await configSourceWith(text)).read()).toEqual({
      kind: "unreadable",
      problems: [{ source: ".sandcastle-drain/config.yaml", reason }],
    });
  });

  test.each([
    [
      "a key given twice",
      "steps:\n  implementer:\n    effort: max\n    effort: low\n",
      "isn't valid YAML at line 4: Map keys must be unique",
    ],
    [
      "a colon in a plain value",
      "steps:\n  implementer:\n    model: claude: opus\n",
      "isn't valid YAML at line 3: Nested mappings are not allowed in compact mappings",
    ],
  ])("refuses a file with %s, at its line", async (_, text, reason) => {
    expect(await (await configSourceWith(text)).read()).toEqual({
      kind: "unreadable",
      problems: [{ source: ".sandcastle-drain/config.yaml", reason }],
    });
  });

  test("names every problem at once, in the file's order", async () => {
    const source = await configSourceWith(
      [
        "steps:",
        "  implementer:",
        "    compactAt: 50000",
        "    efort: max",
        "  security:",
        "    effort: extreme",
        "",
      ].join("\n"),
    );

    expect(await source.read()).toEqual({
      kind: "unreadable",
      problems: [
        "steps.implementer.compactAt is 50000, but Claude Code ignores a compactAt under 100000 tokens",
        'steps.implementer has an unknown key "efort"',
        'steps.security.effort is "extreme", which isn\'t one of low, medium, high, xhigh, max',
      ].map((reason) => ({ source: ".sandcastle-drain/config.yaml", reason })),
    });
  });

  test("reads a file with CRLF line endings and a byte order mark as it reads an LF one", async () => {
    const text = "steps:\n  implementer:\n    maxTurns: 150\n";
    const lf = await (await configSourceWith(text)).read();

    const crlf = await (
      await configSourceWith(`\uFEFF${text.replaceAll("\n", "\r\n")}`)
    ).read();

    expect(lf).toMatchObject({
      kind: "read",
      config: { steps: { implementer: { maxTurns: 150 } } },
    });
    expect(crlf).toEqual(lf);
  });
});

/** A step's defaults: Claude Opus 5.5 at this effort, compacting at 200,000 tokens. */
function opus(effort: Effort): StepSettings {
  return { model: "claude-opus-5-5", effort, compactAt: 200_000 };
}

/** A YamlConfigSource on a temp folder whose config file holds this text. */
async function configSourceWith(text: string): Promise<ConfigSource> {
  const root = await tempFolder("drain-config-");
  const folder = path.join(root, ".sandcastle-drain");
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, "config.yaml"), text);
  return new YamlConfigSource({ root });
}
