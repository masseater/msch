import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedPackages } from "./install-size.ts";

/**
 * Size of the large fixture dependency that is imported only from a secondary export and pushes the
 * package over its budget.
 * @hime5 msch.test.install-size.heavy-bytes
 */
const HEAVY_BYTES = 200_000;

/**
 * Size of the fixture package that is pulled in transitively through the heavy dependency, so the
 * closure must follow nested dependencies.
 * @hime5 msch.test.install-size.deep-bytes
 */
const DEEP_BYTES = 50_000;

/**
 * Size of the small fixture dependency imported from the main entry point.
 * @hime5 msch.test.install-size.light-bytes
 */
const LIGHT_BYTES = 10_000;

/**
 * Size given to the peer and optional peer fixtures, large enough that counting them by mistake
 * would change the reported total.
 * @hime5 msch.test.install-size.peer-bytes
 */
const PEER_BYTES = 500_000;

/**
 * Number of findings for the over-budget package: one stack-catalog dependency and one install-size
 * report.
 * @hime5 msch.test.install-size.expected-findings
 */
const EXPECTED_FINDINGS = 2;

/**
 * Position of the rule name among the space-separated words of a formatted finding.
 * @hime5 msch.test.install-size.stack-rule
 */
const STACK_RULE = 1;

/** Builds a workspace vite config that sets the install-size budget of a published package. */
const configWith = (installSize: string): string =>
  `export default { msch: { publish: { installSize: "${installSize}" } } };\n`;

/** Produces file contents of a given byte count so fixture packages have a known size on disk. */
const filled = (bytes: number): string => Str.repeat(bytes)("x");

/**
 * Manifest of the fixture package with two exports, regular and catalog dependencies and a peer,
 * used by the budget tests.
 * @hime5 msch.test.install-size.published-package
 */
const publishedPackage = `{
  "name": "published",
  "exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts" },
  "dependencies": { "heavy": "1.0.0", "light": "1.0.0", "shared": "catalog:stack" },
  "peerDependencies": { "peer": "1.0.0" }
}`;

/**
 * Fixture repository with sources and installed node_modules, including transitive, peer and
 * optional peer packages.
 * @hime5 msch.test.install-size.installed
 */
const installed = {
  ".gitignore": "node_modules\n",
  "libs/published/src/index.ts":
    'import "light";\nimport type { Heavy } from "heavy";\nexport type { Heavy };\n',
  "libs/published/src/extra.ts": 'export * from "./util.ts";\n',
  "libs/published/src/util.ts": 'import "heavy";\n',
  "libs/published/node_modules/heavy/package.json": `{
    "dependencies": { "deep": "1.0.0" },
    "peerDependencies": { "peer": "1.0.0", "optional": "1.0.0" },
    "peerDependenciesMeta": { "optional": { "optional": true } }
  }`,
  "libs/published/node_modules/heavy/index.js": filled(HEAVY_BYTES),
  "libs/published/node_modules/light/package.json": "{}",
  "libs/published/node_modules/light/index.js": filled(LIGHT_BYTES),
  "libs/published/node_modules/shared/package.json": "{}",
  "node_modules/deep/package.json": "{}",
  "node_modules/deep/index.js": filled(DEEP_BYTES),
  "node_modules/peer/package.json": "{}",
  "node_modules/peer/index.js": filled(PEER_BYTES),
  "node_modules/optional/package.json": "{}",
  "node_modules/optional/index.js": filled(PEER_BYTES),
};

/**
 * Creates a git repository from fixture files, runs the published package checks on it and formats
 * each sorted finding as one line.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPublishedPackages(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
    ),
  );
});

/**
 * Checks that dependencies over the configured budget are reported with their largest entries,
 * leaving peers and optional peers out.
 * @hime5 msch.test.install-size.flags-over-budget
 */
const flagsOverBudget = Effect.gen(function* flagsOverBudget() {
  const findings = yield* findingsFor({
    ...installed,
    "libs/published/package.json": publishedPackage,
    "libs/published/vite.config.ts": configWith("100 kB"),
  });
  const [stack, size] = findings;

  expect(findings).toHaveLength(EXPECTED_FINDINGS);
  expect(stack).toMatch(
    /^libs\/published\/package\.json:4 stack-dependency shared comes from the stack catalog/u,
  );
  expect(size).toContain(
    "libs/published/vite.config.ts:1 install-size installing this package adds 0.3 MB of dependencies besides its peers, over the 100 kB in msch.publish.installSize. Largest: heavy 0.3 MB (imported only from ./extra), light 0.0 MB (imported only from .), shared 0.0 MB.",
  );
});

/**
 * Checks that a generous budget leaves only the stack-catalog finding and no install-size report.
 * @hime5 msch.test.install-size.passes-within-budget
 */
const passesWithinBudget = Effect.gen(function* passesWithinBudget() {
  const findings = yield* findingsFor({
    ...installed,
    "libs/published/package.json": publishedPackage,
    "libs/published/vite.config.ts": configWith("1 MB"),
  });

  expect(
    pipe(
      findings,
      Arr.map((finding) => Str.split(finding, " ")[STACK_RULE]),
    ),
  ).toStrictEqual(["stack-dependency"]);
});

/**
 * Checks that a private package is never measured, even with a zero budget.
 * @hime5 msch.test.install-size.skips-private-packages
 */
const skipsPrivatePackages = Effect.gen(function* skipsPrivatePackages() {
  const findings = yield* findingsFor({
    ...installed,
    "libs/published/package.json":
      '{ "name": "private", "private": true, "dependencies": { "heavy": "1.0.0" } }',
    "libs/published/vite.config.ts": configWith("0 B"),
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("install size", (it) => {
  it.effect(
    "flags a published package whose dependencies exceed msch.publish.installSize, leaving out its peers and optional peers",
    () => flagsOverBudget,
  );

  it.effect("passes a published package within its budget", () => passesWithinBudget);

  it.effect("skips a private package", () => skipsPrivatePackages);
});
