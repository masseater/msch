import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkLicenseFiles } from "./license-files.ts";

/** @hime5 msch.test.license-files.agpl */
const AGPL =
  "                    GNU AFFERO GENERAL PUBLIC LICENSE\n                       Version 3\n";

/** @hime5 msch.test.license-files.mit */
const MIT = "MIT License\n\nCopyright (c) masseater\n";

/** @hime5 msch.test.license-files.workspace */
const WORKSPACE = {
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "package.json": '{ "name": "repo", "private": true }',
  "libs/kit/package.json": '{ "name": "kit" }',
  "libs/internal/package.json": '{ "name": "internal", "private": true }',
};

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkLicenseFiles(root);
  return pipe(
    sortProblems(problems),
    Arr.map(({ file }) => repositoryFiles.relative(root, file)),
  );
});

/** @hime5 msch.test.license-files.accepts-licensed */
const acceptsLicensed = Effect.gen(function* acceptsLicensed() {
  const workspace = yield* findingsFor({ ...WORKSPACE, LICENSE: AGPL, "libs/kit/LICENSE": MIT });
  const single = yield* findingsFor({ "package.json": '{ "name": "single" }', LICENSE: MIT });

  expect({ workspace, single }).toStrictEqual({ workspace: [], single: [] });
});

/** @hime5 msch.test.license-files.flags-wrong-or-missing */
const flagsWrongOrMissing = Effect.gen(function* flagsWrongOrMissing() {
  const missing = yield* findingsFor(WORKSPACE);
  const swapped = yield* findingsFor({ ...WORKSPACE, LICENSE: MIT, "libs/kit/LICENSE": AGPL });

  expect({ missing, swapped }).toStrictEqual({
    missing: ["LICENSE", "libs/kit/LICENSE"],
    swapped: ["LICENSE", "libs/kit/LICENSE"],
  });
});

/** @hime5 msch.test.license-files.skips-unpublished */
const skipsUnpublished = Effect.gen(function* skipsUnpublished() {
  const findings = yield* findingsFor({ "package.json": '{ "name": "repo", "private": true }' });

  expect(findings).toStrictEqual([]);
});

layer(Layer.mergeAll(nodeServicesLayer, fixtureLayer))("checkLicenseFiles", (it) => {
  it.effect("accepts AGPL-3.0 at the root and MIT in a published package", () => acceptsLicensed);

  it.effect("flags a license that is missing or swapped", () => flagsWrongOrMissing);

  it.effect("skips a repository that publishes nothing", () => skipsUnpublished);
});
