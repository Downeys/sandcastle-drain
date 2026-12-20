import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  type Document,
  LineCounter,
  parseDocument,
  visit,
  type YAMLError,
} from "yaml";
import type * as z from "zod";
import type { ConfigSource } from "../../application/contracts/config-source/config-source.ts";
import type { ConfigRead } from "../../application/contracts/config-source/types/config-read.ts";
import type { Check } from "../../domain/checks/check/check.ts";
import type { Config } from "../../domain/work/config/config.ts";
import { DEFAULT_STEPS } from "../../domain/work/config/constants/default-steps.ts";
import { LENSES } from "../../domain/agents/lens/constants/lenses.ts";
import { isMissing } from "../utils/is-missing.ts";
import { CONFIG_FILE } from "./constants/config-file.ts";
import { CONFIG_FILE_SCHEMA } from "./constants/config-file-schema.ts";

type ConfigFile = z.infer<typeof CONFIG_FILE_SCHEMA>;

/**
 * drain's config in the target repo's `.sandcastle-drain/config.yaml`
 * (ADR 0004). drain needs the file, since only the target repo can name its
 * full checks.
 */
export class YamlConfigSource implements ConfigSource {
  readonly #root: string;

  constructor({ root }: { readonly root: string }) {
    this.#root = root;
  }

  readonly read = async (): Promise<ConfigRead> => {
    const text = await this.#text();
    if (text === undefined) {
      return {
        kind: "unreadable",
        problems: [
          {
            source: CONFIG_FILE,
            reason:
              "is missing, and drain needs it to name at least one full check, under checks.full",
          },
        ],
      };
    }
    // YAML 1.2's core schema, so `model: no` stays text.
    const lines = new LineCounter();
    const doc = parseDocument(text, { schema: "core", lineCounter: lines });
    const [error] = doc.errors;
    const problem =
      error === undefined ? aliasProblem(doc, lines) : yamlProblem(error);
    if (problem !== undefined) {
      return {
        kind: "unreadable",
        problems: [{ source: CONFIG_FILE, reason: problem }],
      };
    }
    const parsed = CONFIG_FILE_SCHEMA.safeParse(doc.toJS());
    if (!parsed.success) {
      return {
        kind: "unreadable",
        problems: parsed.error.issues.map((issue) => ({
          source: CONFIG_FILE,
          reason: [issue.path.join("."), issue.message]
            .filter((part) => part !== "")
            .join(" "),
        })),
      };
    }
    return { kind: "read", config: configFrom(parsed.data) };
  };

  /** The config file's text, or undefined if it's missing. */
  async #text(): Promise<string | undefined> {
    try {
      return await readFile(
        path.join(this.#root, ...CONFIG_FILE.split("/")),
        "utf8",
      );
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }
}

/** yaml's first line, without its position, at the line of the file. */
function yamlProblem(error: YAMLError): string {
  const [summary = error.message] = error.message.split("\n");
  const what = summary.replace(/ at line \d+, column \d+:?$/u, "");
  const line = error.linePos?.[0].line;
  return line === undefined
    ? `isn't valid YAML: ${what}`
    : `isn't valid YAML at line ${line}: ${what}`;
}

/**
 * The problem of the first alias that no anchor sets, such as a glob that
 * starts with `*` and isn't quoted, which yaml parses but can't turn into a
 * value.
 */
function aliasProblem(doc: Document, lines: LineCounter): string | undefined {
  let problem: string | undefined;
  visit(doc, {
    Alias(_, alias) {
      if (alias.resolve(doc) !== undefined) return undefined;
      const at = alias.range?.[0];
      const where =
        at === undefined ? "" : ` at line ${lines.linePos(at).line}`;
      problem = `isn't valid YAML${where}: *${alias.source} is an alias with no anchor. Quote a value that starts with *`;
      return visit.BREAK;
    },
  });
  return problem;
}

/**
 * The file's setup and checks, its lenses or else every lens, its UI globs or
 * else none, and each step's defaults with each setting the file sets in
 * place of its default.
 */
function configFrom(file: ConfigFile): Config {
  const set = file.steps ?? {};
  const { implementer, fixer, polisher, lenses } = DEFAULT_STEPS;
  const [first, ...rest] = file.checks.full.map(checkFrom);
  if (first === undefined) {
    throw new Error("The config file's schema let through no full check.");
  }
  const [lens, ...more] = file.lenses ?? LENSES;
  if (lens === undefined) {
    throw new Error("The config file's schema let through no lens.");
  }
  return {
    ...(file.setup === undefined ? {} : { setup: file.setup }),
    checks: {
      fast: (file.checks.fast ?? []).map(checkFrom),
      full: [first, ...rest],
    },
    lenses: [lens, ...more],
    uiFiles: file.ui ?? [],
    steps: {
      implementer: { ...implementer, ...set["implementer"] },
      fixer: { ...fixer, ...set["fixer"] },
      polisher: { ...polisher, ...set["polisher"] },
      lenses: {
        completeness: { ...lenses.completeness, ...set["completeness"] },
        conventions: { ...lenses.conventions, ...set["conventions"] },
        security: { ...lenses.security, ...set["security"] },
        "ui-ux": { ...lenses["ui-ux"], ...set["ui-ux"] },
      },
    },
  };
}

/** A check as the file names it, with its command as `run`. */
function checkFrom({
  name,
  run,
}: {
  readonly name: string;
  readonly run: string;
}): Check {
  return { name, command: run };
}
