import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOracles } from "./index.ts";

/** @hime5 msch.test.verified-boundary-corpus.workspace-yaml */
const WORKSPACE_YAML = `packages:\n  - "libs/*"\n`;

/** @hime5 msch.test.verified-boundary-corpus.oracle-config */
const ORACLE_CONFIG = `export default { msch: { oracles: true } };\n`;

/** @hime5 msch.test.verified-boundary-corpus.slash-offset */
const SLASH_OFFSET = 1;

const corpusProblems = Effect.fn("corpusProblems")(function* corpusProblems(
  entries: Readonly<Record<string, string>>,
) {
  const root = yield* directoryWith({
    "pnpm-workspace.yaml": WORKSPACE_YAML,
    ...entries,
  });
  const problems = yield* checkOracles(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === "verified-boundary-corpus"),
    Arr.map((problem) => Str.slice(root.length + SLASH_OFFSET)(problem.file)),
  );
});

/** @hime5 msch.test.verified-boundary-corpus.rejects-unbacked */
const rejectsUnbackedCorpus = Effect.gen(function* rejectsUnbackedCorpus() {
  const found = yield* corpusProblems({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export const parse = (input: string) => input;\n`,
    "libs/kit/src/samples/a.txt": "hello\n",
    "libs/kit/src/vendor/unbacked.txt": "hello\n",
    "libs/kit/src/index.boundary.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("./samples/a.txt", "utf8");\n`,
    "libs/kit/src/fake-vendor.boundary.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("./vendor/unbacked.txt", "utf8");\n`,
  });

  expect(found).toStrictEqual([
    "libs/kit/src/fake-vendor.boundary.test.ts",
    "libs/kit/src/index.boundary.test.ts",
  ]);
});

/** @hime5 msch.test.verified-boundary-corpus.accepts-backed */
const acceptsBackedCorpora = Effect.gen(function* acceptsBackedCorpora() {
  const found = yield* corpusProblems({
    ".gitattributes": `libs/kit/src/vendored/** linguist-vendored\n`,
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export const parse = (input: string) => input;\n`,
    "libs/kit/src/licensed/LICENSE": "MIT\n",
    "libs/kit/src/licensed/data.txt": "ok\n",
    "libs/kit/src/vendored/data.txt": "ok\n",
    "crates/spec/Cargo.toml": '[package]\nname = "spec"\n',
    "crates/spec/fixtures/cases.json": "[]\n",
    "libs/kit/dist/index.mjs": "export const parse = (x) => x;\n",
    "libs/kit/src/licensed.boundary.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("./licensed/data.txt", "utf8");\n`,
    "libs/kit/src/vendored.boundary.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("./vendored/data.txt", "utf8");\n`,
    "libs/kit/src/conformance.boundary.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("../../../crates/spec/fixtures/cases.json", "utf8");\n`,
    "libs/kit/src/built.boundary.test.ts": `import { readFileSync } from "node:fs";\nreadFileSync("../dist/index.mjs", "utf8");\n`,
  });

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.verified-boundary-corpus.skips-non-file */
const skipsNonFileWitness = Effect.gen(function* skipsNonFileWitness() {
  const found = yield* corpusProblems({
    "libs/kit/package.json": `{ "name": "kit", "exports": { ".": "./src/index.ts" } }`,
    "libs/kit/vite.config.ts": ORACLE_CONFIG,
    "libs/kit/src/index.ts": `export const run = () => 1;\n`,
    "libs/kit/src/index.boundary.test.ts": `import { readFileSync } from "node:fs";\nimport { execFileSync } from "node:child_process";\nreadFileSync("./samples/a.txt", "utf8");\nexecFileSync("node", ["-v"]);\n`,
  });

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("verified-boundary-corpus", (it) => {
  it.effect(
    "rejects file-read-only boundary tests whose corpus lacks provenance",
    () => rejectsUnbackedCorpus,
  );

  it.effect(
    "accepts corpus backed by LICENSE, linguist-vendored, conformance, or dist/",
    () => acceptsBackedCorpora,
  );

  it.effect(
    "skips boundary tests that have a non-file-read boundary witness",
    () => skipsNonFileWitness,
  );
});
