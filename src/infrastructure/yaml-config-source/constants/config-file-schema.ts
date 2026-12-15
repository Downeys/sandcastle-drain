import * as z from "zod";
import { DEFAULT_CONFIG } from "../../../domain/config/constants/default-config.ts";
import { EFFORTS } from "../../../domain/step-settings/constants/efforts.ts";
import { MIN_COMPACT_AT } from "../../../domain/step-settings/constants/min-compact-at.ts";

/** The steps a config file sets, each lens by its name. */
const STEPS = [
  "implementer",
  "fixer",
  "polisher",
  ...Object.keys(DEFAULT_CONFIG.steps.lenses),
];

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
 * `.sandcastle-drain/config.yaml`: each step's settings under `steps`, by the
 * step's name. A setting it leaves out keeps its default. Each issue's
 * message reads after the dotted path to its key, such as
 * `steps.implementer.maxTurns`.
 */
export const CONFIG_FILE_SCHEMA = z
  .strictObject(
    { steps: steps.exactOptional() },
    { error: map("key", "must be a map of settings, such as steps") },
  )
  .nullable();

/**
 * A setting's message: `has no value` for a key a file leaves empty, which
 * a later override file may give a meaning, and else `problem`.
 */
function setting(problem: string | ((input: unknown) => string)) {
  return (issue: { readonly input?: unknown }) => {
    if (issue.input === null) {
      return "has no value. Leave it out to use the default";
    }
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
