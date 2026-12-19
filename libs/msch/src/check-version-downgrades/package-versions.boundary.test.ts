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

const commitAll = Effect.fn("commitAll")(function* commitAll(root: string, subject: string) {
  const repositoryFiles = yield* RepositoryFiles;
  yield* repositoryFiles.gitOutput(root, ["add", "-A"]);
  yield* repositoryFiles.gitOutput(root, [
    "-c",
    "user.name=msch",
    "-c",
    "user.email=msch@example.com",
    "commit",
    "-qm",
    subject,
  ]);
});

/** @hime5 msch.test.package-versions.allows-release-commit */
const allowsReleaseCommit = Effect.gen(function* allowsReleaseCommit() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    { "libs/bumped/package.json": manifest("bumped", "1.0.0") },
    { "libs/bumped/package.json": manifest("bumped", "1.1.0") },
  );
  yield* commitAll(root, "chore(release): 公開する版を上げる (#1)");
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

/** @hime5 msch.test.package-versions.with-two-back */
const withTwoBack = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD~2" });

/** @hime5 msch.test.package-versions.allows-release-pushed-with-change */
const allowsReleasePushedWithChange = Effect.gen(function* allowsReleasePushedWithChange() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    {
      "libs/bumped/package.json": manifest("bumped", "1.0.0"),
      "libs/bumped/src/a.ts": "export const a = 1;\n",
    },
    { "libs/bumped/src/a.ts": "export const a = 2;\n" },
  );
  yield* commitAll(root, "fix(bumped): a を 2 にする (#2)");
  yield* repositoryFiles.writeFile(
    repositoryFiles.join(root, "libs/bumped/package.json"),
    manifest("bumped", "1.0.1"),
  );
  yield* commitAll(root, "chore(release): 公開する版を上げる (#3)");
  const problems = yield* checkPackageVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withTwoBack),
  );

  expect(problems).toStrictEqual([]);
});

/** @hime5 msch.test.package-versions.flags-hand-edit-after-release */
const flagsHandEditAfterRelease = Effect.gen(function* flagsHandEditAfterRelease() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    { "libs/bumped/package.json": manifest("bumped", "1.0.0") },
    { "libs/bumped/package.json": manifest("bumped", "1.0.1") },
  );
  yield* commitAll(root, "chore(release): 公開する版を上げる (#4)");
  yield* repositoryFiles.writeFile(
    repositoryFiles.join(root, "libs/bumped/package.json"),
    manifest("bumped", "1.1.0"),
  );
  yield* commitAll(root, "fix(bumped): 版を手で上げる (#5)");
  const problems = yield* checkPackageVersions(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withTwoBack),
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

  it.effect(
    "allows version bumps committed by chore(release): while still flagging hand edits on top",
    () => allowsReleaseCommit,
  );

  it.effect(
    "allows a release commit pushed together with the change it releases",
    () => allowsReleasePushedWithChange,
  );

  it.effect(
    "flags a version changed by hand in a commit after the release commit",
    () => flagsHandEditAfterRelease,
  );
});
