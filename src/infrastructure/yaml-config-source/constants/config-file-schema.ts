import * as z from "zod";
import { DEFAULT_STEPS } from "../../../domain/config/constants/default-steps.ts";
import { EFFORTS } from "../../../domain/step-settings/constants/efforts.ts";
import { MIN_COMPACT_AT } from "../../../domain/step-settings/constants/min-compact-at.ts";

/** The steps a config file sets, each lens by its name. */
const STEPS = [
  "implementer",
  "fixer",
  "polisher",
  ...Object.keys(DEFAULT_STEPS.lenses),
];

/** A check's name, which is safe in a log file's name. */
const CHECK_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

const CHECK_NAME_PROBLEM =
  'must be letters, digits, ".", "_" and "-", starting with a letter or digit, such as unit-tests';

const NO_FULL_CHECK =
  'needs at least one check, such as "- name: tests" with "run: npm test"';

/** A shell command: text with something besides spaces in it. */
function command(problem: string, noValue?: string) {
  return z
    .string({ error: setting(problem, noValue ?? problem) })
    .regex(/\S/u, { error: problem });
}

const check = z.strictObject(
  {
    name: z
      .string({ error: CHECK_NAME_PROBLEM })
      .regex(CHECK_NAME, { error: CHECK_NAME_PROBLEM }),
    run: command("must be a command, such as npm test"),
  },
  { error: map("key", "must be a check, with its name and run") },
);

/** A check tier's checks, each name once. */
function tier(notAList: (input: unknown) => string) {
  return z
    .array(check, { error: (issue) => notAList(issue.input) })
    .superRefine((checks, context) => {
      for (const [name, named] of Map.groupBy(checks, (each) => each.name)) {
        if (named.length < 2) continue;
        const count = named.length === 2 ? "two" : String(named.length);
        context.addIssue({
          code: "custom",
          message: `has ${count} checks named ${JSON.stringify(name)}`,
          input: checks,
        });
      }
    });
}

const checks = z.preprocess(
  // `checks` with no value, or none at all, names no full check.
  (input) => input ?? {},
  z.strictObject(
    {
      fast: tier(
        () =>
          'must be a list of checks, such as "- name: lint" with "run: npm run lint"',
      )
        .nullable()
        .exactOptional(),
      full: tier((input) =>
        input === undefined || input === null
          ? NO_FULL_CHECK
          : 'must be a list of checks, such as "- name: tests" with "run: npm test"',
      ).min(1, { error: NO_FULL_CHECK }),
    },
    {
      error: map(
        "check tier",
        "must be a map from each check tier to its checks, such as full",
        ". The check tiers are fast and full",
      ),
    },
  ),
);

const stepSettings = z
  .strictObject(
    {
      model: z
        .string({
          error: setting("must be a model's name, such as claude-opus-5-5"),
        })
        .regex(/^\S+$/u, {
          error: "must be a model's name, such as claude-opus-5-5",
        })
        .exactOptional(),
      effort: z
        .enum(EFFORTS, {
          error: setting(
            (input) =>
              `is ${JSON.stringify(input)}, which isn't one of ${EFFORTS.join(", ")}`,
          ),
        })
        .exactOptional(),
      maxTurns: z
        .int({ error: setting("must be a whole number above 0") })
        .positive({ error: "must be a whole number above 0" })
        .exactOptional(),
      maxBudgetUsd: z
        .number({ error: setting("must be a number of US dollars above 0") })
        .positive({ error: "must be a number of US dollars above 0" })
        .exactOptional(),
      compactAt: z
        .int({ error: setting("must be a whole number of tokens") })
        .min(MIN_COMPACT_AT, {
          error: (issue) =>
            `is ${String(issue.input)}, but Claude Code ignores a compactAt under ${MIN_COMPACT_AT} tokens`,
        })
        .exactOptional(),
    },
    { error: map("key", "must be a map of settings, such as effort") },
  )
  .nullable();

const steps = z
  .strictObject(
    Object.fromEntries(
      STEPS.map((step) => [step, stepSettings.exactOptional()]),
    ),
    {
      error: map(
        "step",
        "must be a map from each step to its settings",
        `. The steps are ${STEPS.slice(0, -1).join(", ")} and ${STEPS.at(-1)}`,
      ),
    },
  )
  .nullable();

/**
 * `.sandcastle-drain/config.yaml`: the target repo's setup command, its
 * checks under `checks`, by check tier, as lists of `name` and `run`, with at
 * least one full check, and each step's settings under `steps`, by the
 * step's name. A setting it leaves out keeps its default. Each issue's
 * message reads after the dotted path to its key, such as
 * `steps.implementer.maxTurns`.
 */
export const CONFIG_FILE_SCHEMA = z.preprocess(
  // An empty file, or one of comments, names no full check.
  (input) => input ?? {},
  z.strictObject(
    {
      setup: command(
        "must be a command, such as npm ci",
        "has no value. Leave it out if the repo needs no setup",
      ).exactOptional(),
      checks,
      steps: steps.exactOptional(),
    },
    { error: map("key", "must be a map of settings, such as checks") },
  ),
);

/**
 * A setting's message: `noValue` for a key a file leaves empty, which a
 * later override file may give a meaning, and else `problem`.
 */
function setting(
  problem: string | ((input: unknown) => string),
  noValue = "has no value. Leave it out to use the default",
) {
  return (issue: { readonly input?: unknown }) => {
    if (issue.input === null) return noValue;
    return typeof problem === "string" ? problem : problem(issue.input);
  };
}

/**
 * A map's message: the keys it doesn't know, named as `noun`s, which catches
 * typos, and else `notAMap`.
 */
function map(noun: string, notAMap: string, known = "") {
  return (issue: z.core.$ZodRawIssue) => {
    if (issue.code !== "unrecognized_keys") return notAMap;
    const keys = issue.keys.map((key) => JSON.stringify(key));
    return keys.length === 1
      ? `has an unknown ${noun} ${keys.join("")}${known}`
      : `has unknown ${noun}s ${keys.join(", ")}${known}`;
  };
}
