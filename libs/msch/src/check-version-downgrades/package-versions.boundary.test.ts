import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { changedRepositoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPackageVersions } from "./package-versions.ts";

const manifest = (name: string, version: string, extra = ""): string =>
  `{\n  "name": "${name}",\n  "version": "${version}"${extra}\n}\n`;

/** @hime5 msch.test.package-versions.with-base */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

/** @hime5 msch.test.package-versions.flags-versions-set-by-hand */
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

/** @hime5 msch.test.package-versions.with-parent */
const withParent = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD~1" });

/** @hime5 msch.test.package-versions.allows-release-commit */
const allowsReleaseCommit = Effect.gen(function* allowsReleaseCommit() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    { "libs/bumped/package.json": manifest("bumped", "1.0.0") },
    { "libs/bumped/package.json": manifest("bumped", "1.1.0") },
  );
  yield* repositoryFiles.gitOutput(root, ["add", "-A"]);
  yield* repositoryFiles.gitOutput(root, [
    "-c",
    "user.name=msch",
    "-c",
    "user.email=msch@example.com",
    "commit",
    "-qm",
    "chore(release): 公開する版を上げる (#1)",
  ]);
  const cleanProblems = yield* checkPackageVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withParent),
  );

  expect(cleanProblems).toStrictEqual([]);

  yield* repositoryFiles.writeFile(
    repositoryFiles.join(root, "libs/bumped/package.json"),
    manifest("bumped", "1.2.0"),
  );
  const handEdited = yield* checkPackageVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withParent),
  );

  expect(
    pipe(
      sortProblems(handEdited),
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

  it.effect(
    "allows version bumps committed by chore(release): while still flagging hand edits on top",
    () => allowsReleaseCommit,
  );
});
