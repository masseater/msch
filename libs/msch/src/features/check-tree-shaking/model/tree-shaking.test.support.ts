import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";

import { checkTreeShaking } from "./tree-shaking.ts";

/**
 * Pack entry points of the fixture package, a main module and a second subpath, written as
 * vite.config.ts source.
 * @hime5 msch.test.tree-shaking.pack-entries
 */
export const PACK_ENTRIES = '{ index: "src/index.ts", extra: "src/extra.ts" }';

/**
 * package.json field that maps the fixture's root and second subpath to their source modules.
 * @hime5 msch.test.tree-shaking.exports
 */
export const EXPORTS = '"exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts" }';

/**
 * package.json field listing the two runtime packages the fixture's modules import.
 * @hime5 msch.test.tree-shaking.dependencies
 */
export const DEPENDENCIES = '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0" }';

/**
 * package.json fields declaring the package only the second subpath imports as an optional peer.
 * @hime5 msch.test.tree-shaking.extra-peer
 */
export const EXTRA_PEER =
  '"peerDependencies": { "dep-extra": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true } }';

/**
 * Count of problems the check reports for a fixture whose package cannot be shaken.
 * @hime5 msch.test.tree-shaking.expected-findings
 */
export const EXPECTED_FINDINGS = 2;

/** Builds a fixture vite.config.ts that sets an install size limit and the given pack entries. */
export const config = (entry: string, extra = ""): string =>
  `export default { msch: { publish: { installSize: "1 MB" } }, pack: { entry: ${entry}${extra} } };\n`;

/** Builds a fixture package.json for a public package named pkg with extra fields appended. */
export const manifest = (fields: readonly string[]): string => {
  const lines = ['"name": "pkg"', '"private": false', ...fields];
  return `{\n  ${Arr.join(lines, ",\n  ")}\n}\n`;
};

/**
 * Modules of the fixture package: an index and a subpath re-exporting modules that import separate
 * dependencies, plus a CLI script.
 * @hime5 msch.test.tree-shaking.sources
 */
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

/**
 * Runs the tree-shaking check on a git fixture repository with the given files over the defaults
 * and lists its problems as text lines.
 */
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
