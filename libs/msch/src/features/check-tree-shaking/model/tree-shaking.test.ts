import { layer } from "@effect/vitest";
import { fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import {
  DEPENDENCIES,
  EXPECTED_FINDINGS,
  EXPORTS,
  EXTRA_PEER,
  PACK_ENTRIES,
  config,
  findingsFor,
  manifest,
} from "./tree-shaking.test.support.ts";

/**
 * Checks that a package without a sideEffects field is reported when importing one export also
 * bundles unused modules and packages.
 * @hime5 msch.test.tree-shaking.flags-missing-side-effects
 */
const flagsMissingSideEffects = Effect.gen(function* flagsMissingSideEffects() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest([
      EXPORTS,
      '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0", "dep-extra": "1.0.0" }',
    ]),
  });

  expect(findings).toHaveLength(EXPECTED_FINDINGS);
  expect(findings).toContainEqual(
    expect.stringMatching(
      /^libs\/pkg\/package\.json:4 side-effects importing `first` from `\.` also bundles 2 modules and imports dep-two, which it does not use\./u,
    ),
  );
});

/**
 * Checks that a package declaring sideEffects false with an optional peer for its extra entry
 * passes.
 * @hime5 msch.test.tree-shaking.passes-declared-package
 */
const passesDeclaredPackage = Effect.gen(function* passesDeclaredPackage() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest(['"sideEffects": false', EXPORTS, DEPENDENCIES, EXTRA_PEER]),
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that a dependency used only by one entry must be an optional peer instead of a regular
 * dependency.
 * @hime5 msch.test.tree-shaking.flags-dependency-of-some-entries
 */
const flagsDependencyOfSomeEntries = Effect.gen(function* flagsDependencyOfSomeEntries() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest([
      '"sideEffects": false',
      EXPORTS,
      '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0", "dep-extra": "1.0.0" }',
    ]),
  });

  expect(findings).toStrictEqual([
    "libs/pkg/package.json:6 optional-peer dep-extra is imported only from `./extra`, so installing the other entries must not require it. Move it to peerDependencies, mark it optional in peerDependenciesMeta and keep it in devDependencies.",
  ]);
});

/**
 * Checks that a dependency needed only by the command-line entry may stay a regular dependency.
 * @hime5 msch.test.tree-shaking.keeps-dependency-of-bin
 */
const keepsDependencyOfBin = Effect.gen(function* keepsDependencyOfBin() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest([
      '"sideEffects": false',
      EXPORTS,
      '"bin": { "pkg": "./src/cli.ts" }',
      '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0", "dep-cli": "1.0.0" }',
      EXTRA_PEER,
    ]),
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that an entry listed in sideEffects is not reported, because it exists to run on import.
 * @hime5 msch.test.tree-shaking.keeps-entries-listed-as-side-effects
 */
const keepsEntriesListedAsSideEffects = Effect.gen(function* keepsEntriesListedAsSideEffects() {
  const findings = yield* findingsFor({
    "libs/pkg/vite.config.ts": config(
      '{ index: "src/index.ts", extra: "src/extra.ts", setup: "src/setup.ts" }',
    ),
    "libs/pkg/src/setup.ts":
      'import { register } from "dep-setup";\nimport { one } from "dep-one";\nimport { two } from "dep-two";\nregister(one, two);\n',
    "libs/pkg/package.json": manifest([
      '"sideEffects": ["./dist/setup.mjs"]',
      '"exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts", "./setup": "./src/setup.ts" }',
      DEPENDENCIES,
      '"peerDependencies": { "dep-extra": "1.0.0", "dep-setup": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true }, "dep-setup": { "optional": true } }',
    ]),
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that a bare import and a top-level call are reported when sideEffects false would let a
 * bundler drop them.
 * @hime5 msch.test.tree-shaking.flags-effects-that-side-effects-drops
 */
const flagsEffectsThatSideEffectsDrops = Effect.gen(function* flagsEffectsThatSideEffectsDrops() {
  const findings = yield* findingsFor({
    "libs/pkg/src/first.ts":
      'import { one } from "dep-one";\nimport "dep-two";\none();\nexport const first = (): number => one();\n',
    "libs/pkg/package.json": manifest(['"sideEffects": false', EXPORTS, DEPENDENCIES, EXTRA_PEER]),
  });

  expect(findings).toStrictEqual([
    "libs/pkg/src/first.ts:2 top-level-effect imports a module only for its effect, but sideEffects in package.json does not list this file, so a bundler drops the import. Import what the module exports, or list the entry that exists for its effect in sideEffects.",
    "libs/pkg/src/first.ts:3 top-level-effect runs a statement at the top level for its effect, but sideEffects in package.json does not list this file, so a bundler drops the module when nothing it exports is used. Move the statement into a function that the caller runs, or list the entry that exists for its effect in sideEffects.",
  ]);
});

/**
 * Checks that a private package is not analyzed, since it is never published.
 * @hime5 msch.test.tree-shaking.skips-private-packages
 */
const skipsPrivatePackages = Effect.gen(function* skipsPrivatePackages() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json":
      '{ "name": "pkg", "private": true, "dependencies": { "dep-extra": "1.0.0" } }\n',
  });

  expect(findings).toStrictEqual([]);
});

/**
 * Checks that the dependencies of a workspace package the pack always bundles count as used.
 * @hime5 msch.test.tree-shaking.bundles-private-workspace-packages
 */
const bundlesPrivateWorkspacePackages = Effect.gen(function* bundlesPrivateWorkspacePackages() {
  const findings = yield* findingsFor({
    "libs/pkg/vite.config.ts": config(PACK_ENTRIES, ', deps: { alwaysBundle: ["host"] }'),
    "libs/pkg/src/first.ts":
      'import { one } from "host";\nexport const first = (): number => one();\n',
    "libs/pkg/node_modules/host/package.json": '{ "name": "host", "exports": "./index.ts" }\n',
    "libs/pkg/node_modules/host/index.ts":
      'import { hosted } from "dep-hosted";\nexport const one = (): number => hosted();\n',
    "libs/pkg/package.json": manifest([
      '"sideEffects": false',
      EXPORTS,
      '"dependencies": { "dep-hosted": "1.0.0", "dep-two": "1.0.0" }',
      EXTRA_PEER,
    ]),
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("tree shaking of published packages", (it) => {
  it.effect(
    "flags a package whose single export bundles modules and packages it does not use",
    () => flagsMissingSideEffects,
  );

  it.effect("passes a package that declares sideEffects false", () => passesDeclaredPackage);

  it.effect(
    "flags a dependency imported from only some entries that is not an optional peer",
    () => flagsDependencyOfSomeEntries,
  );

  it.effect("keeps a dependency that only a bin needs", () => keepsDependencyOfBin);

  it.effect(
    "does not flag an entry that sideEffects lists, because it exists for its effect",
    () => keepsEntriesListedAsSideEffects,
  );

  it.effect(
    "flags a top-level statement that sideEffects tells a bundler to drop",
    () => flagsEffectsThatSideEffectsDrops,
  );

  it.effect("skips a private package", () => skipsPrivatePackages);

  it.effect(
    "counts the packages of workspace packages that the pack bundles",
    () => bundlesPrivateWorkspacePackages,
  );
});
