// drain's command line as the end-to-end test runs it: drain's own main(),
// with the test sandbox provider in place of drain's Docker provider. It runs
// as `node drain-cli.ts <root> <stubBinDir> <drain's arguments>`, in the
// target repo.
import { main } from "../../src/main.ts";
import { createTestSandboxProvider } from "../test-sandbox-provider/test-sandbox-provider.ts";

const [root = "", stubBinDir = "", ...drainArgs] = process.argv.slice(2);
const sandboxProvider = await createTestSandboxProvider({ root, stubBinDir });
process.exitCode = await main(drainArgs, { sandboxProvider });
