import { Command, CommanderError } from "commander";
import type { Problem } from "../../application/types/problem.ts";
import type { CliContext } from "./types/cli-context.ts";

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
      "Drain a feature's ready stories, each on its own story branch in a sandbox of its own.",
    )
    .argument("<feature>", "the feature's folder in docs/features/")
    .action(async (feature: string) => {
      const result = await context.drainFeature(feature);
      switch (result.kind) {
        case "nothing-ready":
          stdout.write(`${result.feature.title}: no ready stories\n`);
          return;
        case "no-sandbox":
          stderr.write(
            `drain can't run ${feature} yet: drain's sandbox arrives in stage 3.\n`,
          );
          exitCode = 1;
          return;
        case "finished":
          return;
        case "invalid":
          stderr.write(problemsText(feature, result.problems));
          exitCode = 1;
          return;
        default:
          throw new Error(
            `A drain result of an unknown kind: ${JSON.stringify(result satisfies never)}`,
          );
      }
    });

  try {
    await program.parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode;
    throw error;
  }
  return exitCode;
}

function problemsText(feature: string, problems: readonly Problem[]): string {
  return [
    `drain can't run ${feature}:`,
    ...problems.map(({ source, reason }) => `  ${source}: ${reason}`),
    "",
  ].join("\n");
}
