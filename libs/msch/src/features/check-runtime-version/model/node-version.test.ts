import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkNodeVersion } from "./node-version.ts";

/**
 * Runs the Node.js version check on a fixture repository and returns each finding as file, line and
 * rule.
 */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkNodeVersion(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/**
 * Case where published manifests lack an engines range or allow Node.js below 26, which the check
 * reports.
 * @hime5 msch.test.node-version.flags-manifests-that-admit-an-older-node
 */
const flagsManifestsThatAdmitAnOlderNode = Effect.gen(
  function* flagsManifestsThatAdmitAnOlderNode() {
    const findings = yield* findingsFor({
      "package.json": '{\n  "private": true,\n  "engines": { "node": ">=22.0.0" }\n}\n',
      "libs/published/package.json":
        '{\n  "name": "published",\n  "publishConfig": { "access": "public" }\n}\n',
      "libs/either/package.json":
        '{\n  "publishConfig": {},\n  "engines": { "node": "^24 || >=26" }\n}\n',
      "libs/open/package.json": '{\n  "publishConfig": {},\n  "engines": { "node": "*" }\n}\n',
    });

    expect(findings).toStrictEqual([
      "libs/either/package.json:3 node-version",
      "libs/open/package.json:3 node-version",
      "libs/published/package.json:1 node-version",
      "package.json:3 node-version",
    ]);
  },
);

/**
 * Case where version files, base images, setup inputs and mise tools pin Node.js below 26, which
 * the check reports.
 * @hime5 msch.test.node-version.flags-pinned-versions-below-the-minimum
 */
const flagsPinnedVersionsBelowTheMinimum = Effect.gen(
  function* flagsPinnedVersionsBelowTheMinimum() {
    const findings = yield* findingsFor({
      ".node-version": "v24.11.0\n",
      "apps/server/Dockerfile":
        "FROM ubuntu:26.04 AS fetch\nFROM --platform=linux/amd64 node:22-slim\n",
      ".github/workflows/publish.yml":
        "jobs:\n  publish:\n    steps:\n      - uses: actions/setup-node@v7\n        with:\n          node-version: 24\n",
      "mise.toml": '[tools]\nnode = "24.1.0"\ndotnet = "11.0.100"\n',
    });

    expect(findings).toStrictEqual([
      ".github/workflows/publish.yml:6 node-version",
      ".node-version:1 node-version",
      "apps/server/Dockerfile:2 node-version",
      "mise.toml:2 node-version",
    ]);
  },
);

/**
 * Case where every pin and range requires Node.js 26 and unpublished packages lack engines, so
 * nothing is reported.
 * @hime5 msch.test.node-version.passes-the-supported-runtime
 */
const passesTheSupportedRuntime = Effect.gen(function* passesTheSupportedRuntime() {
  const findings = yield* findingsFor({
    "package.json": '{\n  "private": true,\n  "engines": { "node": ">=26.0.0" }\n}\n',
    "apps/web/package.json": '{ "name": "web", "private": true }\n',
    "apps/unity/Packages/tool/package.json": '{ "name": "dev.example.tool", "unity": "6000.0" }\n',
    "libs/published/package.json":
      '{\n  "publishConfig": {},\n  "engines": { "node": ">=26" }\n}\n',
    ".nvmrc": "26\n",
    "apps/server/Dockerfile": "FROM node:26.13.1-slim\n",
    ".github/workflows/publish.yml":
      "jobs:\n  publish:\n    steps:\n      - uses: actions/setup-node@v7\n        with:\n          node-version: 26\n",
    "mise.toml": '[tools]\nnode = "26"\n',
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("Node.js is 26 or later", (it) => {
  it.effect(
    "flags published packages without engines.node and ranges that admit an older Node.js",
    () => flagsManifestsThatAdmitAnOlderNode,
  );

  it.effect(
    "flags version files, base images, setup inputs and mise tools below the minimum",
    () => flagsPinnedVersionsBelowTheMinimum,
  );

  it.effect(
    "passes Node.js 26 and packages that are not published",
    () => passesTheSupportedRuntime,
  );
});
