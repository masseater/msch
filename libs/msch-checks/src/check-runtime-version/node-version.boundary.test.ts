import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkNodeVersion } from "./node-version.ts";
import { setupPins } from "./version-pins.ts";

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.node-version.flags-manifests-that-admit-an-older-node */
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

/** @hime5 msch.test.node-version.flags-pinned-versions-below-the-minimum */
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

/** @hime5 msch.test.node-version.flags-the-other-spellings-of-a-pin */
const flagsTheOtherSpellingsOfAPin = Effect.gen(function* flagsTheOtherSpellingsOfAPin() {
  const findings = yield* findingsFor({
    ".tool-versions": "python 3.14.0\nnodejs 22.11.0 # lts\nnode 26.0.0 20.0.0\n",
    "apps/worker/app.Containerfile": "FROM node:20\n",
    "action.yml":
      "runs:\n  steps:\n    - uses: actions/setup-node@v7\n      with:\n        node-version: '22.x'\n",
    "apps/web/mise.toml": '[tools]\nnode = { version = "22" }\n',
    ".nvmrc": "# runtime pin\n\n20\n",
    "apps/api/mise.toml": "[tools]\nnode = 20\n",
    ".github/workflows/matrix.yml": `jobs:\n  test:\n    strategy:\n      matrix:\n        node-version: [20, 26]\n    steps:\n      - uses: actions/setup-node@v7\n        with:\n          node-version: \${{ matrix.node }}\n          node-version-file: .nvmrc\n`,
  });

  expect(findings).toStrictEqual([
    ".github/workflows/matrix.yml:5 node-version",
    ".nvmrc:3 node-version",
    ".tool-versions:2 node-version",
    ".tool-versions:3 node-version",
    "action.yml:5 node-version",
    "apps/api/mise.toml:2 node-version",
    "apps/web/mise.toml:2 node-version",
    "apps/worker/app.Containerfile:1 node-version",
  ]);
});

/** @hime5 msch.test.node-version.ignores-pins-that-name-no-version */
const ignoresPinsThatNameNoVersion = Effect.gen(function* ignoresPinsThatNameNoVersion() {
  const findings = yield* findingsFor({
    ".nvmrc": "lts/*\n",
    ".node-version": "\n",
    "apps/server/Dockerfile": "FROM node:lts-alpine\nFROM node:latest\n",
    ".tool-versions": "nodejs lts\n",
    "mise.toml": '[tools]\nnode = "lts"\n',
  });

  expect(findings).toStrictEqual([]);
});

/** @hime5 msch.test.node-version.passes-the-supported-runtime */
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

/** @hime5 msch.test.node-version.flags-aliased-and-merged-pins */
const flagsAliasedAndMergedPins = Effect.gen(function* flagsAliasedAndMergedPins() {
  const workflow = Arr.join(
    [
      'x-node: &node-ver "24"',
      "x-with: &node-with",
      '  node-version: "22"',
      "jobs:",
      "  a:",
      "    steps:",
      "      - uses: actions/setup-node@v7",
      "        with:",
      "          node-version: *node-ver",
      "      - uses: actions/setup-node@v7",
      "        with:",
      "          <<: *node-with",
      "",
    ],
    "\n",
  );
  const findings = yield* findingsFor({
    ".github/workflows/ci.yml": workflow,
  });

  expect(setupPins(workflow)).toStrictEqual([
    { line: 3, column: 3, text: 'node-version: "22"', version: "22" },
    { line: 9, column: 11, text: "node-version: *node-ver", version: "24" },
  ]);
  expect(findings).toStrictEqual([
    ".github/workflows/ci.yml:3 node-version",
    ".github/workflows/ci.yml:9 node-version",
  ]);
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
    "flags .tool-versions, quoted setup inputs and mise tables",
    () => flagsTheOtherSpellingsOfAPin,
  );

  it.effect("ignores pins that name no version", () => ignoresPinsThatNameNoVersion);

  it.effect(
    "passes Node.js 26 and packages that are not published",
    () => passesTheSupportedRuntime,
  );

  it.effect("flags aliased and merged setup-node pins", () => flagsAliasedAndMergedPins);
});
