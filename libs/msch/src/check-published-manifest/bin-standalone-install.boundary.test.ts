import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/** @hime5 msch.bin-standalone-install.test.rule */
const RULE = "bin-standalone-install";

/** @hime5 msch.bin-standalone-install.test.conflict-fixtures */
const CONFLICT_FIXTURES: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "root", "private": true }\n',
  "libs/cli/package.json": `{
  "name": "@r_masseater/cli",
  "bin": { "cli": "./bin/cli.ts" },
  "publishConfig": { "bin": { "cli": "./dist/cli.mjs" } },
  "peerDependencies": {
    "@distilled.cloud/cloudflare": "^1.0.0-rc.18 <1.0.0-rc.21",
    "@effect/platform-node-shared": "^4.1.2",
    "effect": "^4.1.2"
  }
}
`,
  "libs/cli/node_modules/@distilled.cloud/cloudflare/package.json":
    '{ "name": "@distilled.cloud/cloudflare", "version": "1.0.0-rc.20", "peerDependencies": { "effect": "~4.1.7" } }\n',
  "libs/cli/node_modules/@effect/platform-node-shared/package.json":
    '{ "name": "@effect/platform-node-shared", "version": "4.2.1", "peerDependencies": { "effect": "^4.2.1" } }\n',
};

/** @hime5 msch.bin-standalone-install.test.passing-fixtures */
const PASSING_FIXTURES: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "root", "private": true }\n',
  "libs/node-repo/package.json": `{
  "name": "@r_masseater/node-repo",
  "version": "0.13.2",
  "publishConfig": {},
  "peerDependencies": {
    "@effect/platform-node-shared": "^4.1.0",
    "effect": "^4.1.0"
  },
  "peerDependenciesMeta": {
    "@effect/platform-node-shared": { "optional": true }
  }
}
`,
  "libs/workers-tracing/package.json": `{
  "name": "@r_masseater/workers-tracing",
  "bin": { "workers-traces": "./bin/workers-traces.ts" },
  "publishConfig": { "bin": { "workers-traces": "./dist/main.mjs" } },
  "peerDependencies": {
    "@effect/platform-node-shared": "^4.1.2",
    "@r_masseater/node-repo": "workspace:^",
    "effect": "^4.1.2",
    "optional-legacy": "^1.0.0"
  },
  "peerDependenciesMeta": {
    "optional-legacy": { "optional": true }
  }
}
`,
  "libs/workers-tracing/node_modules/@effect/platform-node-shared/package.json":
    '{ "name": "@effect/platform-node-shared", "version": "4.2.1", "peerDependencies": { "effect": "^4.2.1" } }\n',
  "libs/workers-tracing/node_modules/optional-legacy/package.json":
    '{ "name": "optional-legacy", "version": "1.0.0", "peerDependencies": { "effect": "^3.0.0" } }\n',
  "libs/library/package.json": `{
  "name": "@r_masseater/library",
  "publishConfig": {},
  "peerDependencies": {
    "a": "^1.0.0",
    "b": "^1.0.0"
  }
}
`,
  "libs/library/node_modules/a/package.json":
    '{ "name": "a", "version": "1.0.0", "peerDependencies": { "effect": "~4.1.7" } }\n',
  "libs/library/node_modules/b/package.json":
    '{ "name": "b", "version": "1.0.0", "peerDependencies": { "effect": "^4.2.1" } }\n',
};

/** @hime5 msch.bin-standalone-install.test.flags-disjoint-peers */
const flagsConflictingPeersInBinPackage = Effect.gen(function* flagsConflictingPeersInBinPackage() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(CONFLICT_FIXTURES);
  const problems = yield* checkPublishedManifests(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.filter((problem) => problem.rule === RULE),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
      ),
    ),
  ).toStrictEqual([
    'libs/cli/package.json:6 cannot resolve "effect" in a standalone npm install of this bin package: "@distilled.cloud/cloudflare" requires effect@~4.1.7 while "@effect/platform-node-shared" requires effect@^4.2.1. Align their peer ranges so `npm install` and `npx` resolve without ERESOLVE.',
  ]);
});

/** @hime5 msch.bin-standalone-install.test.passes-compatible-and-optional */
const passesCompatiblePeersAndIgnoresOptionalAndLibraries = Effect.gen(
  function* passesCompatiblePeersAndIgnoresOptionalAndLibraries() {
    const root = yield* gitRepositoryWith(PASSING_FIXTURES);
    const problems = yield* checkPublishedManifests(root);

    expect(
      pipe(
        problems,
        Arr.filter((problem) => problem.rule === RULE),
      ),
    ).toStrictEqual([]);
  },
);

layer(fixtureLayer)(
  "published bin packages resolve standalone npm install without ERESOLVE",
  (it) => {
    it.effect(
      "flags disjoint transitive peer ranges that fail standalone npm install",
      () => flagsConflictingPeersInBinPackage,
    );

    it.effect(
      "passes bin packages with compatible peers and ignores optional peers and non-bin libraries",
      () => passesCompatiblePeersAndIgnoresOptionalAndLibraries,
    );
  },
);
