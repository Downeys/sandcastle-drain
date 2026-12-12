// Turns dependency-cruiser's JSON output into [{ from, specifier }] for score.mjs.
import { readFileSync, writeFileSync } from "node:fs";
const [input, output] = process.argv.slice(2);
const result = JSON.parse(readFileSync(input, "utf8"));
const bySource = new Map(result.modules.map((m) => [m.source, m]));
const findings = result.summary.violations.map((v) => {
  if (v.from === v.to || v.rule.name === "every-file-is-in-a-layer") return { from: v.from, specifier: null };
  const dep = bySource.get(v.from)?.dependencies.find((d) => d.resolved === v.to);
  return { from: v.from, specifier: dep?.module ?? `?${v.to}` };
});
writeFileSync(output, JSON.stringify(findings, null, 1));
console.log(`${result.summary.totalCruised} modules, ${result.summary.totalDependenciesCruised} dependencies, ${result.summary.violations.length} violations`);
