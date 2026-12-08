import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { changedRepositoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPackageVersions } from "./package-versions.ts";

/** Writes a package manifest with a name and version. */
const manifest = (name: string, version: string, extra = ""): string =>
  `{\n  "name": "${name}",\n  "version": "${version}"${extra}\n}\n`;

/**
 * Compares changes against the current commit.
 * @hime5 msch.test.package-versions.with-base
 */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

/**
 * Expects a finding only for a published version changed by hand, not for a first version or a
 * private package.
 * @hime5 msch.test.package-versions.flags-versions-set-by-hand
 */
const flagsVersionsSetByHand = Effect.gen(function* flagsVersionsSetByHand() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    {
      "libs/kept/package.json": manifest("kept", "1.0.0"),
      "libs/kept/src/a.ts": "export const a = 1;\n",
      "libs/bumped/package.json": manifest("bumped", "1.0.0"),
      "libs/hidden/package.json": manifest("hidden", "1.0.0", ',\n  "private": true'),
      "libs/fresh/package.json": manifest("fresh", "0.0.0"),
    },
    {
      "libs/kept/src/a.ts": "export const a = 2;\n",
      "libs/bumped/package.json": manifest("bumped", "1.1.0"),
      "libs/hidden/package.json": manifest("hidden", "1.1.0", ',\n  "private": true'),
      "libs/fresh/package.json": manifest("fresh", "0.1.0"),
      "libs/new/package.json": manifest("new", "0.1.0"),
    },
  );
  const problems = yield* checkPackageVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
  );

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual(["libs/bumped/package.json:3 hand-set-version"]);
});

layer(fixtureLayer)("package versions", (it) => {
  it.effect(
    "flags a published version changed by hand, but not a first version or a private package",
    () => flagsVersionsSetByHand,
  );
});
