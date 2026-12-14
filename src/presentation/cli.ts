import { Command, CommanderError } from "commander";
import type { DrainFeatureResult } from "../application/drain-feature/types/drain-feature-result.ts";
import type { Problem } from "../application/types/problem.ts";

type Output = { write(text: string): unknown };

/** The use cases the command line calls, and where it writes. */
export type CliContext = {
  readonly drainFeature: (feature: string) => Promise<DrainFeatureResult>;
  readonly stdout: Output;
  readonly stderr: Output;
};

/** Runs drain's command line and returns its exit code. */
export async function runCli(
  argv: readonly string[],
  context: CliContext,
): Promise<number> {
  const { stdout, stderr } = context;
  let exitCode = 0;

  const program = new Command("drain")
    .description(
      "Turns a feature's stories into reviewed, tested commits on a feature branch.",
    )
    // Commander throws where it would exit, so drain sets its own exit code.
    // Its subcommands take these settings too.
    .exitOverride()
    .configureOutput({
      writeOut: (text) => stdout.write(text),
      writeErr: (text) => stderr.write(text),
    })
    .showHelpAfterError();

  program
    .command("run")
    .description(
      "Check a feature's local stories, and list the ready ones in drain order.",
    )
    .argument("<feature>", "the feature's folder in docs/features/")
    .action(async (feature: string) => {
      const result = await context.drainFeature(feature);
      if (result.kind === "invalid") {
        stderr.write(problemsText(feature, result.problems));
        exitCode = 1;
        return;
      }
      stdout.write(plannedText(result));
    });

  try {
    await program.parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode;
    throw error;
  }
  return exitCode;
}

function plannedText({
  feature,
  stories,
}: Extract<DrainFeatureResult, { kind: "planned" }>): string {
  if (stories.length === 0) return `${feature.title}: no ready stories\n`;
  const count =
    stories.length === 1 ? "1 ready story" : `${stories.length} ready stories`;
  const width = Math.max(...stories.map((story) => story.id.length));
  return [
    `${feature.title}: ${count}, in drain order`,
    ...stories.map((story) => `  ${story.id.padEnd(width)}  ${story.title}`),
    "",
  ].join("\n");
}

function problemsText(feature: string, problems: readonly Problem[]): string {
  return [
    `drain can't run ${feature}:`,
    ...problems.map(({ source, reason }) => `  ${source}: ${reason}`),
    "",
  ].join("\n");
}
