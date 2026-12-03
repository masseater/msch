import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkTreeShaking } from "./tree-shaking.ts";

const PACKAGE = `{
  "name": "pkg",
  "sideEffects": false,
  "exports": { ".": "./src/index.ts" }
}
`;

const hostManifest = (fields: string): string => `{ "name": "host", "private": true${fields} }\n`;

const findingsFor = Effect.fn("findingsFor")(function* findingsFor(host: string) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ".gitignore": "node_modules\n",
    "libs/pkg/vite.config.ts":
      'export default { msch: { publish: { installSize: "1 MB" } }, pack: { entry: { index: "src/index.ts" } } };\n',
    "libs/pkg/package.json": PACKAGE,
    "libs/pkg/src/index.ts":
      'import { section } from "../../host/src/index.ts";\nexport const used = (): string => section();\n',
    "libs/host/package.json": host,
    "libs/host/src/index.ts":
      'export { section } from "./section.ts";\nexport { cli } from "./cli.ts";\n',
    "libs/host/src/section.ts": 'export const section = (): string => "section";\n',
    "libs/host/src/cli.ts": 'console.log("cli");\nexport const cli = (): string => "cli";\n',
  });
  const problems = yield* checkTreeShaking(root);
  return pipe(
    sortProblems(problems),
    Arr.filter((problem) => problem.rule === "bundled-side-effects"),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
    ),
  );
});

const flagsUndeclaredWorkspace = Effect.gen(function* flagsUndeclaredWorkspace() {
  const findings = yield* findingsFor(hostManifest(""));

  expect(findings).toStrictEqual([
    expect.stringMatching(
      /^libs\/pkg\/package\.json:2 bundles modules of `host`, whose package\.json does not declare "sideEffects"\..* Declare "sideEffects": false in libs\/host\/package\.json/u,
    ),
  ]);
});

const passesDeclaredWorkspace = Effect.gen(function* passesDeclaredWorkspace() {
  const findings = yield* findingsFor(hostManifest(', "sideEffects": false'));

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("workspace packages that a published package bundles", (it) => {
  it.effect(
    "flags a bundled workspace package that does not declare sideEffects",
    () => flagsUndeclaredWorkspace,
  );

  it.effect(
    "passes a bundled workspace package that declares sideEffects false",
    () => passesDeclaredWorkspace,
  );
});
