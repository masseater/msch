import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedPackages } from "./install-size.ts";

/** @hime5 msch.test.install-size.heavy-bytes */
const HEAVY_BYTES = 200_000;

/** @hime5 msch.test.install-size.deep-bytes */
const DEEP_BYTES = 50_000;

/** @hime5 msch.test.install-size.light-bytes */
const LIGHT_BYTES = 10_000;

/** @hime5 msch.test.install-size.peer-bytes */
const PEER_BYTES = 500_000;

/** @hime5 msch.test.install-size.expected-findings */
const EXPECTED_FINDINGS = 2;

/** @hime5 msch.test.install-size.stack-rule */
const STACK_RULE = 1;

const configWith = (installSize: string): string =>
  `export default { presets: { "published-library": { installSize: "${installSize}" } } };\n`;

/** @hime5 msch.test.install-size.limits-by-entry */
const limitsByEntry = `export default { presets: { "published-library": { installSize: {
  total: "1 MB", perEntry: "20 kB", entries: { "./missing": "1 MB" },
} } } };
`;

/** @hime5 msch.test.install-size.raised-entry */
const raisedEntry = `export default { presets: { "published-library": { installSize: {
  total: "1 MB", perEntry: "20 kB", entries: { "./extra": "300 kB" },
} } } };
`;

const filled = (bytes: number): string => Str.repeat(bytes)("x");

/** @hime5 msch.test.install-size.published-package */
const publishedPackage = `{
  "name": "published",
  "exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts" },
  "dependencies": { "heavy": "1.0.0", "light": "1.0.0", "shared": "catalog:stack" },
  "peerDependencies": { "peer": "1.0.0" }
}`;

/** @hime5 msch.test.install-size.installed */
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

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.install-size.flags-over-budget */
const flagsOverBudget = Effect.gen(function* flagsOverBudget() {
  const findings = yield* findingsFor({
    ...installed,
    "libs/published/package.json": publishedPackage,
    "libs/published/vite.config.ts": configWith("100 kB"),
  });
  const [stack, size] = findings;

  expect(findings).toHaveLength(EXPECTED_FINDINGS);
  expect(
    Str.startsWith(
      "libs/published/package.json:4 stack-dependency shared comes from the stack catalog",
    )(stack ?? ""),
  ).toBe(true);
  expect(size).toContain(
    "libs/published/vite.config.ts:1 install-size installing this package adds 0.3 MB of dependencies besides its peers, over the 100 kB in the installSize of the published-library preset. Largest: heavy 0.3 MB (imported only from ./extra), light 0.0 MB (imported only from .), shared 0.0 MB.",
  );
});

/** @hime5 msch.test.install-size.passes-within-budget */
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

/** @hime5 msch.test.install-size.skips-private-packages */
const skipsPrivatePackages = Effect.gen(function* skipsPrivatePackages() {
  const findings = yield* findingsFor({
    ...installed,
    "libs/published/package.json":
      '{ "name": "private", "private": true, "dependencies": { "heavy": "1.0.0" } }',
    "libs/published/vite.config.ts": configWith("0 B"),
  });

  expect(findings).toStrictEqual([]);
});

const entryFindings = Effect.fn(function* entryFindings(config: string) {
  const findings = yield* findingsFor({
    ...installed,
    "libs/published/package.json": publishedPackage,
    "libs/published/vite.config.ts": config,
  });
  return pipe(findings, Arr.filter(Str.includes(" entry-install-size ")));
});

/** @hime5 msch.test.install-size.flags-heavy-entry */
const flagsHeavyEntry = Effect.gen(function* flagsHeavyEntry() {
  const findings = yield* entryFindings(limitsByEntry);

  expect(findings).toStrictEqual([
    "libs/published/vite.config.ts:1 entry-install-size ./extra brings in 0.3 MB of dependencies besides the peers, over its limit of 20 kB in the published-library preset: heavy. Make a heavy one an optional peer and load it with import() where it is used, or move the code that needs it to another subpath.",
    "libs/published/vite.config.ts:1 entry-install-size The published-library preset gives a limit to ./missing, which package.json does not export. Name a subpath of exports, or delete the limit.",
  ]);
});

/** @hime5 msch.test.install-size.passes-raised-entry */
const passesRaisedEntry = Effect.gen(function* passesRaisedEntry() {
  const findings = yield* entryFindings(raisedEntry);

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("install size", (it) => {
  it.effect(
    "flags a published package whose dependencies exceed its installSize, leaving out its peers and optional peers",
    () => flagsOverBudget,
  );

  it.effect("passes a published package within its budget", () => passesWithinBudget);

  it.effect("flags a subpath over its limit and a limit of no subpath", () => flagsHeavyEntry);

  it.effect("takes the limit that names the subpath before perEntry", () => passesRaisedEntry);

  it.effect("skips a private package", () => skipsPrivatePackages);
});
