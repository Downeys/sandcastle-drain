// Scores one tool's findings against expected.json.
// Usage: node score.mjs <tool-name> <findings.json>
// findings.json: [{ "from": "src/...", "specifier": "..." | null }]
import { readFileSync } from "node:fs";

const [tool, findingsPath] = process.argv.slice(2);
const expected = JSON.parse(readFileSync(new URL("./expected.json", import.meta.url), "utf8"));
const found = JSON.parse(readFileSync(findingsPath, "utf8"));
const key = (f) => `${f.from.replaceAll("\\", "/")} -> ${f.specifier?.replace(/^node:/, "") ?? "(file)"}`;
const foundKeys = new Set(found.map(key));
const expectedKeys = new Set(expected.map(key));

const missed = expected.filter((e) => !foundKeys.has(key(e)));
const falsePositives = [...foundKeys].filter((k) => !expectedKeys.has(k));

console.log(`${tool}: caught ${expected.length - missed.length}/${expected.length}, false positives ${falsePositives.length}`);
for (const m of missed) console.log(`  missed: ${m.case}  [${key(m)}]`);
for (const k of falsePositives) console.log(`  false positive: ${k}`);
