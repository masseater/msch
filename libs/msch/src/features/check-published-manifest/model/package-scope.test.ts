import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkPublishedManifests } from "./published-manifests.ts";

const OWN_SCOPE_CONFIG = 'export default { msch: { packages: { scope: "@example-org" } } };\n';

const scopeFindings = Effect.fn("scopeFindings")(function* scopeFindings(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkPublishedManifests(root);
  return pipe(
    sortProblems(problems),
    Arr.filter((problem) => problem.rule === "package-scope"),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
    ),
  );
});

const flagsPublishedPackagesOutsideTheScope = Effect.gen(
  function* flagsPublishedPackagesOutsideTheScope() {
    const findings = yield* scopeFindings({
      "package.json": '{ "name": "root", "private": true }\n',
      "apps/web/package.json": '{ "name": "web" }\n',
      "libs/scoped/package.json":
        '{ "name": "@r_masseater/scoped", "publishConfig": { "access": "public" } }\n',
      "libs/bare/package.json":
        '{\n  "publishConfig": { "access": "public" },\n  "name": "bare"\n}\n',
      "libs/other/package.json": '{ "name": "@other/tool", "publishConfig": {} }\n',
      "libs/kept/package.json": '{ "name": "kept", "private": true, "publishConfig": {} }\n',
    });
    expect(findings).toStrictEqual([
      "libs/bare/package.json:3 package-scope",
      "libs/other/package.json:1 package-scope",
    ]);
  },
);

const followsTheConfiguredScope = Effect.gen(function* followsTheConfiguredScope() {
  const manifests = {
    "package.json": '{ "name": "root", "private": true }\n',
    "libs/own/package.json": '{ "name": "@example-org/own", "publishConfig": {} }\n',
    "libs/default/package.json": '{ "name": "@r_masseater/tool", "publishConfig": {} }\n',
  };
  const configured = yield* scopeFindings({ ...manifests, "vite.config.ts": OWN_SCOPE_CONFIG });
  const unconfigured = yield* scopeFindings(manifests);
  expect([configured, unconfigured]).toStrictEqual([
    ["libs/default/package.json:1 package-scope"],
    ["libs/own/package.json:1 package-scope"],
  ]);
});

layer(fixtureLayer)("published packages use the owner's scope", (it) => {
  it.effect(
    "flags a published package outside @r_masseater",
    () => flagsPublishedPackagesOutsideTheScope,
  );
  it.effect(
    "takes the scope from msch.packages.scope in the root vite.config.ts",
    () => followsTheConfiguredScope,
  );
});
