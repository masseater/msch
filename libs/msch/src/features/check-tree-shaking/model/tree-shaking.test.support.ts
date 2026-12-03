import { Array as Arr, Effect, pipe } from "effect";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkTreeShaking } from "./tree-shaking.ts";

export const PACK_ENTRIES = '{ index: "src/index.ts", extra: "src/extra.ts" }';
export const EXPORTS = '"exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts" }';
export const DEPENDENCIES = '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0" }';
export const EXTRA_PEER =
  '"peerDependencies": { "dep-extra": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true } }';
export const EXPECTED_FINDINGS = 2;

export const config = (entry: string, extra = ""): string =>
  `export default { msch: { publish: { installSize: "1 MB" } }, pack: { entry: ${entry}${extra} } };\n`;

export const manifest = (fields: readonly string[]): string => {
  const lines = ['"name": "pkg"', '"private": false', ...fields];
  return `{\n  ${Arr.join(lines, ",\n  ")}\n}\n`;
};

const sources = {
  "libs/pkg/src/index.ts":
    'export { first } from "./first.ts";\nexport { second } from "./second.ts";\n',
  "libs/pkg/src/first.ts":
    'import { one } from "dep-one";\nexport const first = (): number => one();\n',
  "libs/pkg/src/second.ts":
    'import { two } from "dep-two";\nexport const second: number = two();\n',
  "libs/pkg/src/extra.ts":
    'import { extra } from "dep-extra";\nexport { first } from "./first.ts";\nexport { second } from "./second.ts";\nexport const used = (): number => extra();\n',
  "libs/pkg/src/cli.ts": 'import { run } from "dep-cli";\nrun();\n',
};

export const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ".gitignore": "node_modules\n",
    "libs/pkg/vite.config.ts": config(PACK_ENTRIES),
    ...sources,
    ...files,
  });
  const problems = yield* checkTreeShaking(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
    ),
  );
});
