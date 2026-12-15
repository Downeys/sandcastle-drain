import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseDocument, type YAMLError } from "yaml";
import type * as z from "zod";
import type { ConfigSource } from "../../application/contracts/config-source/config-source.ts";
import type { ConfigRead } from "../../application/contracts/config-source/types/config-read.ts";
import type { Config } from "../../domain/config/config.ts";
import { DEFAULT_CONFIG } from "../../domain/config/constants/default-config.ts";
import type { StepSettings } from "../../domain/step-settings/step-settings.ts";
import { isMissing } from "../utils/is-missing.ts";
import { CONFIG_FILE } from "./constants/config-file.ts";
import { CONFIG_FILE_SCHEMA } from "./constants/config-file-schema.ts";

type ConfigFile = z.infer<typeof CONFIG_FILE_SCHEMA>;

/**
 * drain's config in the target repo's `.sandcastle-drain/config.yaml`
 * (ADR 0004). Without the file, every step keeps its defaults.
 */
export class YamlConfigSource implements ConfigSource {
  readonly #root: string;

  constructor({ root }: { readonly root: string }) {
    this.#root = root;
  }

  readonly read = async (): Promise<ConfigRead> => {
    const text = await this.#text();
    if (text === undefined) return { kind: "read", config: DEFAULT_CONFIG };
    // YAML 1.2's core schema, so `model: no` stays text.
    const doc = parseDocument(text, { schema: "core" });
    const [error] = doc.errors;
    if (error !== undefined) {
      return {
        kind: "unreadable",
        problems: [{ source: CONFIG_FILE, reason: yamlProblem(error) }],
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

/** The defaults, with each setting the file sets in place of its default. */
function configFrom(file: ConfigFile): Config {
  const set = file?.steps ?? {};
  const { implementer, fixer, polisher, lenses } = DEFAULT_CONFIG.steps;
  return {
    steps: {
      implementer: { ...implementer, ...set["implementer"] },
      fixer: { ...fixer, ...set["fixer"] },
      polisher: { ...polisher, ...set["polisher"] },
      lenses: Object.fromEntries(
        Object.entries(lenses).map(
          ([lens, settings]): [string, StepSettings] => [
            lens,
            { ...settings, ...set[lens] },
          ],
        ),
      ),
    },
  };
}
