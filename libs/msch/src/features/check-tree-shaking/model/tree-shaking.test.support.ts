import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";

import { checkTreeShaking } from "./tree-shaking.ts";

/** @hime5 msch.test.tree-shaking.pack-entries Pack entry points of the fixture package, a main module and a second subpath, written as vite.config.ts source. */
export const PACK_ENTRIES = '{ index: "src/index.ts", extra: "src/extra.ts" }';

/** @hime5 msch.test.tree-shaking.exports package.json field that maps the fixture's root and second subpath to their source modules. */
export const EXPORTS = '"exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts" }';

/** @hime5 msch.test.tree-shaking.dependencies package.json field listing the two runtime packages the fixture's modules import. */
export const DEPENDENCIES = '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0" }';

/** @hime5 msch.test.tree-shaking.extra-peer package.json fields declaring the package only the second subpath imports as an optional peer. */
export const EXTRA_PEER =
  '"peerDependencies": { "dep-extra": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true } }';

/** @hime5 msch.test.tree-shaking.expected-findings Count of problems the check reports for a fixture whose package cannot be shaken. */
export const EXPECTED_FINDINGS = 2;

export const config = (entry: string, extra = ""): string =>
  `export default { msch: { publish: { installSize: "1 MB" } }, pack: { entry: ${entry}${extra} } };\n`;

export const manifest = (fields: readonly string[]): string => {
  const lines = ['"name": "pkg"', '"private": false', ...fields];
  return `{\n  ${Arr.join(lines, ",\n  ")}\n}\n`;
};

/** @hime5 msch.test.tree-shaking.sources Modules of the fixture package: an index and a subpath re-exporting modules that import separate dependencies, plus a CLI script. */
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
