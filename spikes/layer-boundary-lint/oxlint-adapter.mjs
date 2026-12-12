// Turns oxlint's JSON output into [{ from, specifier }] for score.mjs.
import { readFileSync, writeFileSync } from "node:fs";
const [input, output] = process.argv.slice(2);
const { diagnostics } = JSON.parse(readFileSync(input, "utf8"));
const findings = diagnostics.map((d) => ({
  from: d.filename.replaceAll("\\", "/"),
  specifier: /'([^']+)' import is restricted/.exec(d.message)?.[1] ?? null,
}));
writeFileSync(output, JSON.stringify(findings, null, 1));
console.log(`${diagnostics.length} diagnostics`);
