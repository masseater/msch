import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { changedRepositoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, pipe } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { expect } from "vite-plus/test";

import { checkDowngrades } from "./version-downgrade.ts";

const lines = (text: readonly string[]): string => pipe([...text, ""], Arr.join("\n"));

/** @hime5 msch.version-downgrade.test.with-base */
const withBase = ConfigProvider.fromUnknown({ VPA_BASE: "HEAD" });

/** @hime5 msch.version-downgrade.test.unavailable */
const UNAVAILABLE = 503;

const registryAnswering = (answer: () => Response): HttpClient.HttpClient =>
  HttpClient.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, answer())));

const publishedAt = (times: Readonly<Record<string, string>>): HttpClient.HttpClient =>
  registryAnswering(() => Response.json({ time: times }));

/** @hime5 msch.version-downgrade.test.registry-unavailable */
const registryUnavailable = registryAnswering(() => new Response("", { status: UNAVAILABLE }));

/** @hime5 msch.version-downgrade.test.snapshot */
const SNAPSHOT = "1.0.0-rc.5-ab785fc";

/** @hime5 msch.version-downgrade.test.candidate */
const CANDIDATE = "1.0.0-rc.6";

const prereleaseFindings = Effect.fn(function* prereleaseFindings(
  [before, after]: readonly [string, string],
  registry: HttpClient.HttpClient,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(
    { "pnpm-workspace.yaml": lines(["catalog:", `  drizzle-orm: ${before}`]) },
    { "pnpm-workspace.yaml": lines(["catalog:", `  drizzle-orm: ${after}`]) },
  );
  const problems = yield* checkDowngrades(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
    Effect.provideService(HttpClient.HttpClient, registry),
  );
  return pipe(
    problems,
    Arr.map((problem) => `${repositoryFiles.relative(root, problem.file)} ${problem.rule}`),
  );
});

/** @hime5 msch.version-downgrade.test.prerelease-order */
const prereleaseOrder = Effect.gen(function* prereleaseOrder() {
  const snapshotFirst = publishedAt({
    [SNAPSHOT]: "2026-08-11T00:00:00.000Z",
    [CANDIDATE]: "2026-11-20T00:00:00.000Z",
  });
  const candidateFirst = publishedAt({
    [SNAPSHOT]: "2026-11-20T00:00:00.000Z",
    [CANDIDATE]: "2026-08-11T00:00:00.000Z",
  });

  const findings = yield* Effect.all(
    {
      laterButLowerInSemVer: prereleaseFindings([SNAPSHOT, CANDIDATE], snapshotFirst),
      earlierAndLowerInSemVer: prereleaseFindings([SNAPSHOT, CANDIDATE], candidateFirst),
      earlierButHigherInSemVer: prereleaseFindings([CANDIDATE, SNAPSHOT], snapshotFirst),
      laterAndHigherInSemVer: prereleaseFindings([CANDIDATE, SNAPSHOT], candidateFirst),
      lowerWithoutRegistry: prereleaseFindings([SNAPSHOT, CANDIDATE], registryUnavailable),
      higherWithoutRegistry: prereleaseFindings([CANDIDATE, SNAPSHOT], registryUnavailable),
    },
    { concurrency: "unbounded" },
  );

  expect(findings).toStrictEqual({
    laterButLowerInSemVer: [],
    earlierAndLowerInSemVer: ["pnpm-workspace.yaml version-downgrade"],
    earlierButHigherInSemVer: ["pnpm-workspace.yaml version-downgrade"],
    laterAndHigherInSemVer: [],
    lowerWithoutRegistry: ["pnpm-workspace.yaml version-downgrade"],
    higherWithoutRegistry: [],
  });
});

/** @hime5 msch.version-downgrade.test.before-fixtures */
const BEFORE_FIXTURES: Readonly<Record<string, string>> = {
  "package.json": lines([
    "{",
    '  "dependencies": { "effect": "^4.1.2", "kept": "1.0.0" },',
    '  "engines": { "node": ">=26" },',
    '  "packageManager": "pnpm@12.20.0",',
    '  "devEngines": { "packageManager": [{ "name": "pnpm", "version": "10.0.0" }] }',
    "}",
  ]),
  "pnpm-workspace.yaml": lines(["catalog:", "  semver: 7.8.6", "  raised: 1.0.0"]),
  "Cargo.toml": lines([
    "[workspace.package]",
    'rust-version = "1.90"',
    "[dependencies]",
    'serde = "1.0.220"',
  ]),
};

/** @hime5 msch.version-downgrade.test.after-fixtures */
const AFTER_FIXTURES: Readonly<Record<string, string>> = {
  "package.json": lines([
    "{",
    '  "dependencies": { "effect": "^4.0.0", "kept": "1.0.0", "added": "0.1.0" },',
    '  "engines": { "node": ">=24" },',
    '  "packageManager": "pnpm@12.20.0",',
    '  "devEngines": { "packageManager": [{ "name": "pnpm", "version": "9.0.0" }] }',
    "}",
  ]),
  "pnpm-workspace.yaml": lines(["catalog:", "  semver: 7.7.0", "  raised: 2.0.0"]),
  "Cargo.toml": lines([
    "[workspace.package]",
    'rust-version = "1.88"',
    "[dependencies]",
    'serde = { version = "1.0.200" }',
  ]),
};

/** @hime5 msch.version-downgrade.test.flags-downgrades */
const flagsDowngrades = Effect.gen(function* flagsDowngrades() {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* changedRepositoryWith(BEFORE_FIXTURES, AFTER_FIXTURES);
  const problems = yield* checkDowngrades(root).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, withBase),
    Effect.provideService(HttpClient.HttpClient, registryUnavailable),
  );

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    ),
  ).toStrictEqual([
    "Cargo.toml:2 version-downgrade",
    "Cargo.toml:4 version-downgrade",
    "package.json:2 version-downgrade",
    "package.json:3 version-downgrade",
    "package.json:5 version-downgrade",
    "pnpm-workspace.yaml:2 version-downgrade",
  ]);
});

layer(fixtureLayer)("version downgrade", (it) => {
  it.effect("flags versions lower than the base commit's", () => flagsDowngrades);

  it.effect(
    "orders prereleases of one npm release by when the registry published them",
    () => prereleaseOrder,
  );
});
