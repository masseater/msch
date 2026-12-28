import { fileURLToPath } from "node:url";

import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkRemovedPeers } from "./removed-peers.ts";

/** @hime5 msch.test.removed-peers.msch-manifest */
const MSCH_MANIFEST = fileURLToPath(new URL("../../../msch/package.json", import.meta.url));

const findingsFor = Effect.fn(function* findingsFor(overrides: readonly string[]) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "private": true }\n',
    "pnpm-workspace.yaml": pipe(
      ["packages:", "  - libs/*", "overrides:", ...overrides, ""],
      Arr.join("\n"),
    ),
  });
  const problems = yield* checkRemovedPeers(root, MSCH_MANIFEST);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

/** @hime5 msch.test.removed-peers.flags-removed-peer */
const flagsRemovingAPeerMschNeeds = Effect.gen(function* flagsRemovingAPeerMschNeeds() {
  const everywhere = yield* findingsFor(['  eslint: "-"']);
  const underTheDependent = yield* findingsFor(['  "eslint-plugin-baseline-js>eslint": "-"']);

  expect([everywhere, underTheDependent]).toStrictEqual([
    ["pnpm-workspace.yaml:4 removed-peer"],
    ["pnpm-workspace.yaml:4 removed-peer"],
  ]);
});

/** @hime5 msch.test.removed-peers.passes-other-overrides */
const passesOtherOverrides = Effect.gen(function* passesOtherOverrides() {
  const findings = yield* findingsFor([
    '  "example-parser>typescript": "-"',
    '  "example-plugin>eslint": "-"',
    "  eslint: ^9.29.0",
  ]);

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("overrides keep the peers msch needs", (it) => {
  it.effect("flags removing a peer of a package msch runs", () => flagsRemovingAPeerMschNeeds);

  it.effect(
    "passes removals under other packages and version overrides",
    () => passesOtherOverrides,
  );
});
