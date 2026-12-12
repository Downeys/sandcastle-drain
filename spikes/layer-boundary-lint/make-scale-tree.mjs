// Writes a legal onion of 4 x N files under scale/src/ for timing runs.
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
const n = Number(process.argv[2] ?? 250);
const inner = { domain: null, application: "domain", infrastructure: "application", presentation: "application" };
rmSync("scale", { recursive: true, force: true });
for (const [layer, inward] of Object.entries(inner)) {
  mkdirSync(`scale/src/${layer}`, { recursive: true });
  for (let i = 0; i < n; i++) {
    const imports = [`import { value${(i + 1) % n} } from "./m${(i + 1) % n}.js";`, `import type { Shape${(i + 2) % n} } from "./m${(i + 2) % n}.js";`];
    if (inward) imports.push(`import { value${i} as inner${i} } from "../${inward}/m${i}.js";`);
    const body = Array.from({ length: 20 }, (_, k) => `export function f${k}(shape: Shape${i}): number {\n  return shape.size * ${k} + value${i};\n}`).join("\n");
    writeFileSync(`scale/src/${layer}/m${i}.ts`, `${imports.join("\n")}\n\nexport interface Shape${i} { readonly size: number; readonly next?: Shape${(i + 2) % n} }\nexport const value${i}: number = ${i};\nexport const uses${i} = [value${(i + 1) % n}${inward ? `, inner${i}` : ""}];\n\n${body}\n`);
  }
}
writeFileSync("scale/src/main.ts", `import { value0 } from "./presentation/m0.js";\nexport const start = value0;\n`);
console.log(`wrote ${4 * n + 1} files`);
