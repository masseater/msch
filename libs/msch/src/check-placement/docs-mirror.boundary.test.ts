import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkDocsMirror } from "./docs-mirror.ts";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

const manifest = (name: string): string => lines([`{ "name": "${name}", "private": true }`]);

const publishedManifest = (name: string): string => lines([`{ "name": "${name}" }`]);

/** @hime5 msch.test.docs-mirror.flags-mirrored-lists */
const flagsMirroredLists = Effect.gen(function* flagsMirroredLists() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": lines(["packages:", "  - libs/*"]),
    "libs/alpha/package.json": manifest("@scope/alpha"),
    "libs/beta/package.json": manifest("@scope/beta"),
    "libs/gamma/package.json": manifest("gamma"),
    "AGENTS.md": lines([
      "# Workspaces",
      "",
      "- `libs/alpha` holds the parser.",
      "- `@scope/beta` renders it.",
      "- gamma glues them.",
    ]),
    "libs/alpha/README.md": lines(["Uses `@scope/beta` and `libs/gamma`.", "", "See libs/alpha."]),
    "libs/beta/AGENTS.md": lines(["Pairs with gammaray and libs/alphabet."]),
  });
  const problems = yield* checkDocsMirror(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual(["AGENTS.md:3 docs-mirror"]);
});

/** @hime5 msch.test.docs-mirror.passes-published-package-names */
const passesPublishedPackageNames = Effect.gen(function* passesPublishedPackageNames() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "pnpm-workspace.yaml": lines(["packages:", "  - libs/*"]),
    "libs/alpha/package.json": publishedManifest("@scope/alpha"),
    "libs/beta/package.json": publishedManifest("@scope/beta"),
    "libs/gamma/package.json": publishedManifest("@scope/gamma"),
    "libs/delta/package.json": publishedManifest("@scope/delta"),
    "README.md": lines(["Install @scope/alpha, @scope/beta, @scope/gamma or @scope/delta."]),
    "AGENTS.md": lines(["The sources are libs/alpha, libs/beta and libs/gamma"]),
  });
  const problems = yield* checkDocsMirror(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual(["AGENTS.md:1 docs-mirror"]);
});

layer(fixtureLayer)("docs mirror", (it) => {
  it.effect("flags docs that list three or more other workspaces", () => flagsMirroredLists);

  it.effect(
    "lets docs name published packages, but still flags three or more directories",
    () => passesPublishedPackageNames,
  );
});
