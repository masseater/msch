import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPublishedManifests } from "./published-manifests.ts";

/** @hime5 msch.own-peer-version.test.rule */
const RULE = "own-peer-version";

const lockfileWith = (section: string, found: string): string => `lockfileVersion: '9.0'

importers:

  .: {}

  libs/cli:
    ${section}:
      '@r_masseater/reader':
        specifier: 1.0.0
        version: 1.0.0(@r_masseater/words@${found})
      '@r_masseater/words':
        specifier: ${found}
        version: ${found}

packages:

  '@r_masseater/reader@1.0.0':
    resolution: {integrity: sha512-AAAA}
    peerDependencies:
      '@r_masseater/words': 0.2.0

  '@r_masseater/words@${found}':
    resolution: {integrity: sha512-BBBB}

snapshots:

  '@r_masseater/reader@1.0.0(@r_masseater/words@${found})':
    dependencies:
      '@r_masseater/words': ${found}

  '@r_masseater/words@${found}': {}
`;

const manifestWith = (section: string, found: string): string => `{
  "name": "@r_masseater/cli",
  "publishConfig": {},
  "${section}": {
    "@r_masseater/reader": "1.0.0",
    "@r_masseater/words": "${found}"
  }
}
`;

const reported = Effect.fnUntraced(function* reported(section: string, found: string) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "root", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    "pnpm-lock.yaml": lockfileWith(section, found),
    "libs/cli/package.json": manifestWith(section, found),
  });
  const problems = yield* checkPublishedManifests(root);
  return pipe(
    problems,
    Arr.filter((problem) => problem.rule === RULE),
    Arr.map(
      (problem) =>
        `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.message}`,
    ),
  );
});

layer(fixtureLayer)("published packages ship own packages that accept each other", (it) => {
  it.effect("flags a dependency that names another version of an own package", () =>
    Effect.gen(function* flagsAMismatch() {
      const found = yield* reported("dependencies", "0.2.1");

      expect(found).toStrictEqual([
        'libs/cli/package.json:5 ships "@r_masseater/reader", and @r_masseater/reader@1.0.0 needs @r_masseater/words@0.2.0 while pnpm-lock.yaml holds @r_masseater/words@0.2.1. npm warns or fails on that peer when a consumer installs this package. Raise the packages of this scope together, to versions that accept each other; while their release is still under way, wait for the rest of it.',
      ]);
    }),
  );

  it.effect("passes versions that name each other", () =>
    Effect.gen(function* passesAMatch() {
      const found = yield* reported("dependencies", "0.2.0");

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect("passes a mismatch that only development uses", () =>
    Effect.gen(function* passesDevelopment() {
      const found = yield* reported("devDependencies", "0.2.1");

      expect(found).toStrictEqual([]);
    }),
  );
});
