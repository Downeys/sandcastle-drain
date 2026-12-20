// The onion's dependency rule (ADR 0002), for dependency-cruiser.
// test/boundary-check/boundary-check.test.ts checks every rule against a small onion.
import { getAvailableTranspilers } from "dependency-cruiser";

// Without a TypeScript it supports, dependency-cruiser skips every .ts file
// and still exits 0, as it does on TypeScript 7.0. Fail instead.
const typescript = getAvailableTranspilers().find(
  (t) => t.name === "typescript",
);
if (!typescript?.available) {
  throw new Error(
    `dependency-cruiser can't parse TypeScript here. It supports TypeScript ${typescript?.version}.`,
  );
}

const LAYERS =
  "^src/(domain|application|infrastructure|presentation)/|^src/main[.]ts$";
const TESTS = "[.]test[.]ts$";
const VITEST = "^node_modules/(vitest|@vitest)/";
const FAKES = "^src/.+/fakes/";
const FIXTURES = "^src/.+/fixtures/";

export default {
  forbidden: [
    {
      name: "domain-imports-only-domain",
      severity: "error",
      from: { path: "^src/domain/", pathNot: TESTS },
      to: { pathNot: "^src/domain/" },
    },
    {
      name: "domain-tests-import-domain-and-vitest",
      severity: "error",
      from: { path: `^src/domain/.+${TESTS}` },
      to: { pathNot: ["^src/domain/", VITEST, FAKES] },
    },
    {
      name: "application-imports-only-domain",
      severity: "error",
      from: { path: "^src/application/", pathNot: TESTS },
      to: { pathNot: "^src/(application|domain)/" },
    },
    {
      name: "application-tests-import-inward-and-vitest",
      severity: "error",
      from: { path: `^src/application/.+${TESTS}` },
      to: { pathNot: ["^src/(application|domain)/", VITEST] },
    },
    {
      name: "infrastructure-imports-application-domain-and-libraries",
      severity: "error",
      from: { path: "^src/infrastructure/" },
      to: {
        path: ["^src/", "^test/"],
        pathNot: "^src/(application|domain|infrastructure)/",
      },
    },
    {
      name: "presentation-imports-application-and-libraries",
      severity: "error",
      from: { path: "^src/presentation/" },
      to: {
        path: ["^src/", "^test/"],
        pathNot: "^src/(application|presentation)/",
      },
    },
    {
      name: "only-tests-import-vitest-fakes-and-fixtures",
      severity: "error",
      from: { path: "^src/", pathNot: [TESTS, FAKES, FIXTURES] },
      to: { path: [VITEST, FAKES, FIXTURES] },
    },
  ],
  required: [
    {
      name: "every-file-is-in-a-layer",
      comment: "Every file under src/ belongs to one layer or is src/main.ts.",
      severity: "error",
      module: { path: "^src/", pathNot: LAYERS },
      to: { path: "^(?!)$" },
    },
  ],
  options: {
    doNotFollow: { path: "^node_modules/" },
    // Without this, type-only imports go unchecked.
    tsPreCompilationDeps: true,
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "types", "node", "default"],
      extensions: [".ts", ".js", ".d.ts"],
      mainFields: ["module", "main", "types"],
    },
  },
};
