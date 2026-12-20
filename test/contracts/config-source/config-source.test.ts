// The ConfigSource contract's suite (.claude/rules/testing.md): every config
// source gives back the config a target repo sets.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { stringify } from "yaml";
import type { ConfigSource } from "../../../src/application/contracts/config-source/config-source.ts";
import { FakeConfigSource } from "../../../src/application/contracts/config-source/fakes/fake-config-source.ts";
import type { Check } from "../../../src/domain/checks/check/check.ts";
import type { Config } from "../../../src/domain/work/config/config.ts";
import type { StepSettings } from "../../../src/domain/agents/step-settings/step-settings.ts";
import type { Effort } from "../../../src/domain/agents/step-settings/types/effort.ts";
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
    arrange: async ({
      setup,
      checks,
      lenses,
      uiFiles,
      steps: { lenses: lensSettings, ...steps },
    }) => {
      return configSourceWith(
        stringify({
          ...(setup === undefined ? {} : { setup }),
          checks: { fast: tier(checks.fast), full: tier(checks.full) },
          lenses,
          ui: uiFiles,
          steps: { ...steps, ...lensSettings },
        }),
      );
    },
  },
];

/**
 * A config that sets every setting: setup, checks in both tiers, the lenses
 * in an order of its own, the UI globs, and every setting of every step, none
 * to its default.
 */
const everySetting: Config = {
  setup: "npm ci && npm run build",
  checks: {
    fast: [
      { name: "lint", command: "npm run lint" },
      { name: "unit-tests", command: "npm test -- --project unit" },
    ],
    full: [
      { name: "types", command: "npm run typecheck" },
      { name: "tests_1.all", command: "npm test\nnpm run test:e2e" },
    ],
  },
  lenses: ["security", "ui-ux", "completeness"],
  uiFiles: ["src/ui/**", "**/*.{css,tsx}", "public/icon-?.svg"],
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
  /** The least a config file must name: one full check. */
  const FULL_CHECK =
    "checks:\n  full:\n    - name: tests\n      run: npm test\n";

  /** The defaults of ADR 0004 and ADR 0007, as the story gives them. */
  const defaults: Config = {
    checks: { fast: [], full: [{ name: "tests", command: "npm test" }] },
    lenses: ["completeness", "conventions", "security", "ui-ux"],
    uiFiles: [],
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

  /** The problem of a target repo with no config file. */
  const missing = {
    kind: "unreadable",
    problems: [
      {
        source: ".sandcastle-drain/config.yaml",
        reason:
          "is missing, and drain needs it to name at least one full check, under checks.full",
      },
    ],
  };

  test("refuses to start when the target repo has no config file, since drain needs a full check", async () => {
    const source = new YamlConfigSource({
      root: await tempFolder("drain-config-"),
    });

    expect(await source.read()).toEqual(missing);
  });

  test("refuses to start when .sandcastle-drain is a file, not a folder", async () => {
    const root = await tempFolder("drain-config-");
    await writeFile(path.join(root, ".sandcastle-drain"), "");

    expect(await new YamlConfigSource({ root }).read()).toEqual(missing);
  });

  test.each([
    ["a file that names only a full check", ""],
    ["steps with no value", "steps:\n"],
    ["a step with no value", "steps:\n  implementer:\n  security:\n"],
  ])("gives each step its defaults for %s", async (_, text) => {
    expect(await (await configSourceWith(text + FULL_CHECK)).read()).toEqual({
      kind: "read",
      config: defaults,
    });
  });

  test("takes a fast tier with no value as no fast checks", async () => {
    const source = await configSourceWith(
      "checks:\n  fast:\n  full:\n    - name: tests\n      run: npm test\n",
    );

    expect(await source.read()).toEqual({ kind: "read", config: defaults });
  });

  test("lets each tier hold a check of the same name as the other's", async () => {
    const source = await configSourceWith(
      [
        "checks:",
        "  fast:",
        "    - name: tests",
        "      run: npm test -- --changed",
        "  full:",
        "    - name: tests",
        "      run: npm test",
        "",
      ].join("\n"),
    );

    expect(await source.read()).toEqual({
      kind: "read",
      config: {
        ...defaults,
        checks: {
          fast: [{ name: "tests", command: "npm test -- --changed" }],
          full: [{ name: "tests", command: "npm test" }],
        },
      },
    });
  });

  test("changes only the settings a file sets, and every other step keeps its defaults", async () => {
    const source = await configSourceWith(
      "steps:\n  implementer:\n    maxTurns: 150\n  security:\n    effort: xhigh\n" +
        FULL_CHECK,
    );

    expect(await source.read()).toEqual({
      kind: "read",
      config: {
        ...defaults,
        steps: {
          ...defaults.steps,
          implementer: { ...opus("xhigh"), maxTurns: 150 },
          lenses: { ...defaults.steps.lenses, security: opus("xhigh") },
        },
      },
    });
  });

  test("takes the lenses a file lists, in its order, and keeps the settings of a lens it leaves out", async () => {
    const source = await configSourceWith(
      "lenses: [security, completeness]\nsteps:\n  ui-ux:\n    effort: low\n" +
        FULL_CHECK,
    );

    expect(await source.read()).toEqual({
      kind: "read",
      config: {
        ...defaults,
        lenses: ["security", "completeness"],
        steps: {
          ...defaults.steps,
          lenses: { ...defaults.steps.lenses, "ui-ux": opus("low") },
        },
      },
    });
  });

  test("takes an empty ui as no UI files", async () => {
    const source = await configSourceWith("ui: []\n" + FULL_CHECK);

    expect(await source.read()).toEqual({ kind: "read", config: defaults });
  });

  test("takes every kind of glob drain matches", async () => {
    const globs = [
      "src/ui/**",
      "**/*.css",
      "*.html",
      "app/{pages,components}/**/*.tsx",
      "src/**.vue",
      "public/icon-?.svg",
      "styles/main.scss",
    ];

    const source = await configSourceWith(
      stringify({ ui: globs }) + FULL_CHECK,
    );

    expect(await source.read()).toEqual({
      kind: "read",
      config: { ...defaults, uiFiles: globs },
    });
  });

  test("takes a compactAt of 100000 tokens, the smallest Claude Code honours", async () => {
    const source = await configSourceWith(
      "steps:\n  fixer:\n    compactAt: 100000\n" + FULL_CHECK,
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
      "a lens it doesn't know",
      "lenses: [completeness, secruity]\n",
      'lenses.1 is "secruity", which isn\'t one of completeness, conventions, security, ui-ux',
    ],
    [
      "a lens that isn't text",
      "lenses:\n  - security: {}\n",
      'lenses.0 is {"security":{}}, which isn\'t one of completeness, conventions, security, ui-ux',
    ],
    [
      "a lens listed twice",
      "lenses: [completeness, security, security]\n",
      'lenses.2 repeats "security"',
    ],
    [
      "an empty list of lenses",
      "lenses: []\n",
      "lenses needs at least one lens, such as security",
    ],
    [
      "lenses with no value",
      "lenses:\n",
      "lenses has no value. Leave it out to use the default",
    ],
    [
      "lenses that aren't a list",
      "lenses: security\n",
      "lenses must be a list of lenses, such as [conventions, security]",
    ],
    [
      "a ui with no value",
      "ui:\n",
      "ui has no value. Leave it out if the repo has no UI files",
    ],
    [
      "a ui that isn't a list",
      "ui: src/ui/**\n",
      'ui must be a list of globs, such as ["src/ui/**"]',
    ],
    [
      "a glob that isn't text",
      "ui: [5]\n",
      'ui.0 is 5, but must be a glob of *, **, ? and {a,b} from the repo\'s root, such as "src/ui/**"',
    ],
    [
      "a top-level key it doesn't know",
      "delivery: pr\n",
      'has an unknown key "delivery"',
    ],
    [
      "a setup with no value",
      "setup:\n",
      "setup has no value. Leave it out if the repo needs no setup",
    ],
    [
      "a blank setup",
      "setup: '  '\n",
      "setup must be a command, such as npm ci",
    ],
    [
      "a setup that isn't text",
      "setup:\n  - npm ci\n",
      "setup must be a command, such as npm ci",
    ],
    [
      "a check tier it doesn't know",
      "checks:\n  slow: []\n  full:\n    - name: tests\n      run: npm test\n",
      'checks has an unknown check tier "slow". The check tiers are fast and full',
    ],
    [
      "a fast tier that isn't a list",
      "checks:\n  fast: npm run lint\n  full:\n    - name: tests\n      run: npm test\n",
      'checks.fast must be a list of checks, such as "- name: lint" with "run: npm run lint"',
    ],
    [
      "a fast check whose name has a space",
      "checks:\n  fast:\n    - name: unit tests\n      run: npm test\n  full:\n    - name: tests\n      run: npm test\n",
      'checks.fast.0.name must be letters, digits, ".", "_" and "-", starting with a letter or digit, such as unit-tests',
    ],
  ])("refuses %s, and says why", async (_, text, reason) => {
    // Every file needs a full check, which only the check tests leave out.
    const file = text.startsWith("checks:") ? text : text + FULL_CHECK;

    expect(await (await configSourceWith(file)).read()).toEqual({
      kind: "unreadable",
      problems: [{ source: ".sandcastle-drain/config.yaml", reason }],
    });
  });

  test.each([
    ["a character class", "src/[ab]/**"],
    ["a closing bracket", "src/ui]/**"],
    ["a backslash", "src\\ui\\**"],
    ["a negation", "!src/ui/**"],
    ["a leading slash", "/src/ui/**"],
    ["an empty glob", ""],
    ["a blank glob", "  "],
    ["nested braces", "src/{ui,{views,pages}}/**"],
    ["a brace never closed", "src/{ui,views/**"],
    ["a brace never opened", "src/ui,views}/**"],
  ])(
    "refuses a UI glob with %s, which drain doesn't match",
    async (_, glob) => {
      const source = await configSourceWith(
        stringify({ ui: ["src/ui/**", glob] }) + FULL_CHECK,
      );

      expect(await source.read()).toEqual({
        kind: "unreadable",
        problems: [
          {
            source: ".sandcastle-drain/config.yaml",
            reason: `ui.1 is ${JSON.stringify(glob)}, but must be a glob of *, **, ? and {a,b} from the repo's root, such as "src/ui/**"`,
          },
        ],
      });
    },
  );

  test.each([
    ["an empty file", ""],
    ["a file of comments", "# Name the checks here.\n"],
    ["a file of steps alone", "steps:\n  implementer:\n    maxTurns: 150\n"],
    ["checks with no value", "checks:\n"],
    [
      "checks with no full tier",
      "checks:\n  fast:\n    - name: lint\n      run: npm run lint\n",
    ],
    ["a full tier with no value", "checks:\n  full:\n"],
    ["an empty full tier", "checks:\n  full: []\n"],
  ])("refuses %s, which names no full check", async (_, text) => {
    expect(await (await configSourceWith(text)).read()).toEqual({
      kind: "unreadable",
      problems: [
        {
          source: ".sandcastle-drain/config.yaml",
          reason:
            'checks.full needs at least one check, such as "- name: tests" with "run: npm test"',
        },
      ],
    });
  });

  test.each([
    [
      "checks that aren't a map",
      "checks: npm test\n",
      "checks must be a map from each check tier to its checks, such as full",
    ],
    [
      "a full tier that isn't a list",
      "checks:\n  full: npm test\n",
      'checks.full must be a list of checks, such as "- name: tests" with "run: npm test"',
    ],
    [
      "a check that isn't a map",
      "checks:\n  full:\n    - npm test\n",
      "checks.full.0 must be a check, with its name and run",
    ],
    [
      "a check key it doesn't know",
      "checks:\n  full:\n    - name: tests\n      run: npm test\n      timeout: 60\n",
      'checks.full.0 has an unknown key "timeout"',
    ],
    [
      "a check with no name",
      "checks:\n  full:\n    - run: npm test\n",
      'checks.full.0.name must be letters, digits, ".", "_" and "-", starting with a letter or digit, such as unit-tests',
    ],
    [
      "a check name with a slash",
      "checks:\n  full:\n    - name: ../tests\n      run: npm test\n",
      'checks.full.0.name must be letters, digits, ".", "_" and "-", starting with a letter or digit, such as unit-tests',
    ],
    [
      "a check name that starts with a dot",
      "checks:\n  full:\n    - name: .tests\n      run: npm test\n",
      'checks.full.0.name must be letters, digits, ".", "_" and "-", starting with a letter or digit, such as unit-tests',
    ],
    [
      "a check with no run",
      "checks:\n  full:\n    - name: tests\n",
      "checks.full.0.run must be a command, such as npm test",
    ],
    [
      "a blank run",
      "checks:\n  full:\n    - name: tests\n      run: ' '\n",
      "checks.full.0.run must be a command, such as npm test",
    ],
    [
      "a run that isn't text",
      "checks:\n  full:\n    - name: tests\n      run: 5\n",
      "checks.full.0.run must be a command, such as npm test",
    ],
    [
      "two checks of one tier with one name",
      "checks:\n  full:\n    - name: tests\n      run: npm test\n    - name: types\n      run: npm run typecheck\n    - name: tests\n      run: npm run test:e2e\n",
      'checks.full has two checks named "tests"',
    ],
    [
      "a file that isn't a map",
      "- steps\n",
      "must be a map of settings, such as checks",
    ],
    [
      "a file of text",
      "Opus everywhere, please.\n",
      "must be a map of settings, such as checks",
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
    [
      "a glob that YAML reads as an alias",
      "ui:\n  - src/ui/**\n  - **/*.css\n",
      "isn't valid YAML at line 3: **/*.css is an alias with no anchor. Quote a value that starts with *",
    ],
  ])("refuses a file with %s, at its line", async (_, text, reason) => {
    expect(await (await configSourceWith(text + FULL_CHECK)).read()).toEqual({
      kind: "unreadable",
      problems: [{ source: ".sandcastle-drain/config.yaml", reason }],
    });
  });

  test("reads an alias of an anchor the file sets", async () => {
    const source = await configSourceWith(
      "steps:\n  fixer: &quick\n    effort: low\n  polisher: *quick\n" +
        FULL_CHECK,
    );

    expect(await source.read()).toEqual({
      kind: "read",
      config: {
        ...defaults,
        steps: { ...defaults.steps, fixer: opus("low"), polisher: opus("low") },
      },
    });
  });

  test("names every problem at once, in the file's order", async () => {
    const source = await configSourceWith(
      [
        "setup: ' '",
        "checks:",
        "  full:",
        "    - name: unit tests",
        "      run: npm test",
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
        "setup must be a command, such as npm ci",
        'checks.full.0.name must be letters, digits, ".", "_" and "-", starting with a letter or digit, such as unit-tests',
        "steps.implementer.compactAt is 50000, but Claude Code ignores a compactAt under 100000 tokens",
        'steps.implementer has an unknown key "efort"',
        'steps.security.effort is "extreme", which isn\'t one of low, medium, high, xhigh, max',
      ].map((reason) => ({ source: ".sandcastle-drain/config.yaml", reason })),
    });
  });

  test("reads a file with CRLF line endings and a byte order mark as it reads an LF one", async () => {
    const text = "steps:\n  implementer:\n    maxTurns: 150\n" + FULL_CHECK;
    const lf = await (await configSourceWith(text)).read();

    const crlf = await (
      await configSourceWith(`\uFEFF${text.replaceAll("\n", "\r\n")}`)
    ).read();

    expect(lf).toMatchObject({
      kind: "read",
      config: {
        checks: { full: [{ name: "tests", command: "npm test" }] },
        steps: { implementer: { maxTurns: 150 } },
      },
    });
    expect(crlf).toEqual(lf);
  });
});

/** A check tier's checks as a config file names them, each command as `run`. */
function tier(checks: readonly Check[]) {
  return checks.map(({ name, command }) => ({ name, run: command }));
}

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
