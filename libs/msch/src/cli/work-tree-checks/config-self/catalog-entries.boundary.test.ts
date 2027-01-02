import { layer } from "@effect/vitest";
import { checkCatalogEntries } from "@r_masseater/msch-checks/check-catalog-entries";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RENOVATE_PRESET_SETTINGS } from "./config-self.ts";

const checkCatalog = (root: string): ReturnType<typeof checkCatalogEntries> =>
  checkCatalogEntries(root, RENOVATE_PRESET_SETTINGS);

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/** @hime5 msch.test.catalog-entries.prune-off-fixture */
const FIXTURE = {
  "pnpm-workspace.yaml": lines([
    "packages:",
    "  - libs/*",
    "catalog:",
    "  used: 1.0.0",
    "minimumReleaseAgeExcludePrune: false",
  ]),
};

/** @hime5 msch.test.catalog-entries.flags-prune-settings-that-are-off */
const flagsPruneSettingsThatAreOff = Effect.gen(function* flagsPruneSettingsThatAreOff() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(FIXTURE);
  const problems = yield* checkCatalog(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual(["pnpm-workspace.yaml:5 prune-setting-off"]);
});

/** @hime5 msch.test.catalog-entries.accepts-prune-settings-that-are-on */
const acceptsPruneSettingsThatAreOn = Effect.gen(function* acceptsPruneSettingsThatAreOn() {
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": lines(["minimumReleaseAgeExcludePrune: true"]),
  });
  const problems = yield* checkCatalog(root);

  expect(problems).toStrictEqual([]);
});

/** @hime5 msch.test.catalog-entries.plugins */
const PLUGINS: Readonly<Record<string, string>> = {
  "libs/plugin/package.json": lines([
    "{",
    '  "private": true,',
    '  "dependencies": { "kit": "0.1.0" }',
    "}",
  ]),
  "libs/plugin/.claude-plugin/plugin.json": "{}\n",
  "libs/npm-plugin/package.json": lines([
    "{",
    '  "name": "npm-plugin",',
    '  "dependencies": { "kit": "0.1.0" }',
    "}",
  ]),
  "libs/npm-plugin/.claude-plugin/plugin.json": "{}\n",
};

/** @hime5 msch.test.catalog-entries.flags-dependencies-written-outside-the-catalog */
const flagsDependenciesWrittenOutsideTheCatalog = Effect.gen(
  function* flagsDependenciesWrittenOutsideTheCatalog() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "pnpm-workspace.yaml": lines([
        "packages:",
        "  - libs/*",
        "catalog:",
        "  listed: 1.0.0",
        "  other: 1.0.0",
        "minimumReleaseAgeExcludePrune: true",
      ]),
      "package.json": lines([
        "{",
        '  "devDependencies": { "listed": "catalog:", "bare": "2.0.0" }',
        "}",
      ]),
      "libs/a/package.json": lines([
        "{",
        '  "dependencies": { "other": "catalog:", "ranged": "^1.0.0", "sibling": "workspace:*" },',
        '  "devDependencies": { "local": "link:../x", "tool": "npm:real@1.0.0" },',
        '  "peerDependencies": { "peer": "^1.0.0" }',
        "}",
      ]),
      "docs/package.json": lines(["{", '  "dependencies": { "outside": "1.0.0" }', "}"]),
      ...PLUGINS,
    });
    const problems = yield* checkCatalog(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.map(
          (problem) =>
            `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
        ),
      ),
    ).toStrictEqual([
      "libs/a/package.json:2 uncataloged-dependency",
      "libs/a/package.json:3 uncataloged-dependency",
      "libs/npm-plugin/package.json:3 uncataloged-dependency",
      "package.json:2 uncataloged-dependency",
    ]);
  },
);

/** @hime5 msch.test.catalog-entries.raised-at-once-lock */
const RAISED_AT_ONCE_LOCK = lines([
  "lockfileVersion: '9.0'",
  "importers:",
  "  .: {}",
  "packages:",
  "  '@effect/platform-node@4.2.1':",
  "    resolution: {integrity: sha512-a}",
  "  effect@4.2.1:",
  "    resolution: {integrity: sha512-b}",
  "  oxlint@1.98.0:",
  "    resolution: {integrity: sha512-c}",
  "  zod@4.6.6:",
  "    resolution: {integrity: sha512-d}",
  "snapshots:",
  "  '@effect/platform-node@4.2.1': {}",
  "  effect@4.2.1: {}",
  "  oxlint@1.98.0: {}",
  "  zod@4.6.6: {}",
]);

const ageRepositoryWith = (settings: readonly string[]): ReturnType<typeof gitRepositoryWith> =>
  gitRepositoryWith({
    "pnpm-workspace.yaml": lines(["minimumReleaseAgeExcludePrune: true", ...settings]),
    "pnpm-lock.yaml": RAISED_AT_ONCE_LOCK,
  });

const ageMessagesIn = Effect.fn(function* ageMessagesIn(root: string) {
  const problems = yield* checkCatalog(root);
  return pipe(
    problems,
    Arr.map(({ line, rule, message }) => `${String(line)} ${rule} ${message}`),
  );
});

const ageMessagesWith = Effect.fn(function* ageMessagesWith(settings: readonly string[]) {
  const root = yield* ageRepositoryWith(settings);
  return yield* ageMessagesIn(root);
});

const settingsIn = Effect.fn(function* settingsIn(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, "pnpm-workspace.yaml"));
  return Option.getOrElse(text, () => "");
});

/** @hime5 msch.test.catalog-entries.adds-packages-pnpm-still-waits-for */
const addsPackagesPnpmStillWaitsFor = Effect.gen(function* addsPackagesPnpmStillWaitsFor() {
  const root = yield* ageRepositoryWith([
    "minimumReleaseAgeExclude:",
    "  - own-tool # exit: never",
    '  - "@other/*"',
    "  - oxlint",
    "overrides:",
    "  glob: ^15.0.14 # exit: npm:textlint allows glob@>=15.0.14",
  ]);
  const first = yield* ageMessagesIn(root);
  const written = yield* settingsIn(root);
  const second = yield* ageMessagesIn(root);

  expect(first).toStrictEqual([
    expect.stringContaining(
      "2 release-age-gap `minimumReleaseAgeExclude` left out `@effect/**`, `effect`. ",
    ),
  ]);
  expect(written).toBe(
    lines([
      "minimumReleaseAgeExcludePrune: true",
      "minimumReleaseAgeExclude:",
      "  - own-tool # exit: never",
      '  - "@other/*"',
      "  - oxlint",
      "  - '@effect/**'",
      "  - effect",
      "overrides:",
      "  glob: ^15.0.14 # exit: npm:textlint allows glob@>=15.0.14",
    ]),
  );
  expect(second).toStrictEqual([]);
});

/** @hime5 msch.test.catalog-entries.accepts-excluded-packages */
const acceptsExcludedPackages = Effect.gen(function* acceptsExcludedPackages() {
  const excluded = yield* ageMessagesWith([
    "minimumReleaseAgeExclude:",
    '  - "@effect/*"',
    "  - effect",
    "  - oxlint",
  ]);
  const withoutWait = yield* ageMessagesWith(["minimumReleaseAge: 0"]);

  expect([excluded, withoutWait]).toStrictEqual([[], []]);
});

/** @hime5 msch.test.catalog-entries.flags-config-dependencies-written-twice */
const flagsConfigDependenciesWrittenTwice = Effect.gen(
  function* flagsConfigDependenciesWrittenTwice() {
    const root = yield* gitRepositoryWith({
      "pnpm-workspace.yaml": lines([
        "catalog:",
        "  shell: &shell 0.14.2",
        "  kit: 1.0.0",
        "catalogs:",
        "  extra:",
        "    other: 2.0.0",
        "minimumReleaseAgeExcludePrune: true",
        "configDependencies:",
        "  shell: *shell",
        "  kit: 1.0.0",
        '  other: "1.9.0"',
        "  alone: 3.0.0",
      ]),
    });
    const problems = yield* checkCatalog(root);

    expect(
      pipe(
        problems,
        Arr.map(({ line, column, rule }) => `${String(line)}:${String(column)} ${rule}`),
      ),
    ).toStrictEqual(["10:8 pinned-config-dependency", "11:10 pinned-config-dependency"]);
  },
);

layer(fixtureLayer)("catalog entries", (it) => {
  it.effect(
    "flags config dependencies that write the version of the catalog again",
    () => flagsConfigDependenciesWrittenTwice,
  );

  it.effect("flags prune settings that are off", () => flagsPruneSettingsThatAreOff);

  it.effect("accepts prune settings that are on", () => acceptsPruneSettingsThatAreOn);

  it.effect(
    "flags dependencies whose version is written in package.json instead of the catalog",
    () => flagsDependenciesWrittenOutsideTheCatalog,
  );

  it.effect(
    "adds the locked packages that Renovate raises at once and pnpm waits for, and keeps the other lines",
    () => addsPackagesPnpmStillWaitsFor,
  );

  it.effect("accepts packages that pnpm does not wait for", () => acceptsExcludedPackages);
});
