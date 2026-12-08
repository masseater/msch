import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPackSettings } from "./pack-settings.ts";

/** Writes the package.json of a public scoped package for a fixture workspace. */
const published = (name: string): string =>
  `{ "name": "@r_masseater/${name}", "publishConfig": { "access": "public" } }\n`;

/**
 * Checks that published packages whose pack runs publint loosely, not at all or has no pack are
 * reported, while strict ones, private and app workspaces pass.
 * @hime5 msch.test.pack-settings.flags-published-packages-without-strict-publint
 */
const flagsPublishedPackagesWithoutStrictPublint = Effect.gen(
  function* flagsPublishedPackagesWithoutStrictPublint() {
    const repositoryFiles = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "package.json": '{ "name": "root", "private": true }\n',
      "libs/strict/package.json": published("strict"),
      "libs/strict/vite.config.ts":
        'export default { pack: { entry: ["src/index.ts"], publint: { strict: true } } };\n',
      "libs/listed/package.json": published("listed"),
      "libs/listed/vite.config.ts":
        'export default { pack: [{ entry: ["a.ts"] }, { entry: ["b.ts"], publint: { strict: true } }] };\n',
      "libs/loose/package.json": published("loose"),
      "libs/loose/vite.config.ts":
        'export default {\n  pack: { entry: ["src/index.ts"], publint: true },\n};\n',
      "libs/missing/package.json": published("missing"),
      "libs/missing/vite.config.ts":
        'export default {\n  test: {},\n  pack: { entry: ["src/index.ts"] },\n};\n',
      "libs/unpacked/package.json": published("unpacked"),
      "libs/unpacked/vite.config.ts": "export default {};\n",
      "libs/kept/package.json": '{ "name": "kept", "private": true, "publishConfig": {} }\n',
      "libs/kept/vite.config.ts": 'export default { pack: { entry: ["src/index.ts"] } };\n',
      "apps/web/package.json": '{ "name": "web" }\n',
      "apps/web/vite.config.ts": 'export default { pack: { entry: ["src/index.ts"] } };\n',
    });
    const problems = yield* checkPackSettings(root);

    expect(
      pipe(
        sortProblems(problems),
        Arr.map(
          (problem) =>
            `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
        ),
      ),
    ).toStrictEqual([
      "libs/loose/vite.config.ts:2 pack-publint",
      "libs/missing/vite.config.ts:3 pack-publint",
      "libs/unpacked/vite.config.ts:1 pack-publint",
    ]);
  },
);

layer(fixtureLayer)("published packages check their packed manifest", (it) => {
  it.effect(
    "flags a published package whose pack does not run publint in strict mode",
    () => flagsPublishedPackagesWithoutStrictPublint,
  );
});
