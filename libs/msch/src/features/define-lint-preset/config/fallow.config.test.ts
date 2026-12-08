import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import { expect, test } from "vite-plus/test";

import { boundariesOf, fallowOf } from "./fallow.config.ts";

/** Writes the package.json of a private module workspace exporting its source index. */
const workspacePackage = (name: string): string =>
  `{ "name": "${name}", "private": true, "type": "module", "exports": { ".": "./src/index.ts" } }`;

/**
 * Minimal module source given to each sample workspace.
 * @hime5 msch.test.fallow-config.sample-source
 */
const SAMPLE_SOURCE = "export const sample = 1;\n";

/**
 * Repository with one workspace per group and a library whose code is partly used only by tests or
 * pulls from test support.
 * @hime5 msch.test.fallow-config.fixture
 */
const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "fixture-root", "private": true, "type": "module" }',
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - libs/*\n  - tools/*\n  - infra/*\n",
  "apps/sample/package.json": workspacePackage("apps-sample"),
  "apps/sample/src/index.ts": SAMPLE_SOURCE,
  "tools/sample/package.json": workspacePackage("tools-sample"),
  "tools/sample/src/index.ts": SAMPLE_SOURCE,
  "infra/sample/package.json": workspacePackage("infra-sample"),
  "infra/sample/src/index.ts": SAMPLE_SOURCE,
  "libs/fixture/package.json": workspacePackage("fixture"),
  "libs/fixture/src/index.ts":
    'import { used } from "./values.ts";\nimport { supportValue } from "./values.test.support.ts";\nexport const answer = used + supportValue;\n',
  "libs/fixture/src/values.ts": "export const used = 1;\nexport const onlyForTests = 2;\n",
  "libs/fixture/src/helper.ts": "export const testHelper = 3;\n",
  "libs/fixture/src/values.test.support.ts": "export const supportValue = 4;\n",
  "libs/fixture/src/values.test.ts":
    'import { onlyForTests } from "./values.ts";\nimport { testHelper } from "./helper.ts";\nexport const sum = onlyForTests + testHelper;\n',
};

/**
 * Fallow settings of the fixture repository: production mode with boundaries for its workspaces.
 * @hime5 msch.test.fallow-config.repository-fallow
 */
const REPOSITORY_FALLOW = {
  production: true,
  ...boundariesOf(["apps/sample", "tools/sample", "infra/sample", "libs/fixture"]),
};

/**
 * Writes the fallow preset built from the fixture's settings into the repository and returns its
 * path.
 */
const writeConfig = Effect.fn("writeConfig")(function* writeConfig(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = path.join(root, "fallow.config.json");
  const text = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(
    fallowOf([REPOSITORY_FALLOW]),
  );
  yield* fs.writeFileString(config, text);
  return config;
});

/**
 * Runs the installed fallow on a repository with the preset config and returns its compact output
 * lines.
 */
const findingsOf = Effect.fn("findingsOf")(function* findingsOf(
  root: string,
  args: readonly string[],
) {
  const path = yield* Path.Path;
  const repository = path.resolve(import.meta.dirname, "..", "..", "..", "..", "..", "..");
  const fallow = path.join(repository, "node_modules", ".bin", "fallow");
  const config = yield* writeConfig(root);
  const handle = yield* ChildProcess.make(fallow, [
    ...args,
    "--root",
    root,
    "--config",
    config,
    "--quiet",
    "--format",
    "compact",
  ]);
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  return Str.split(output, "\n");
});

/**
 * Checks that production analysis reports files and exports only tests use, and that a library
 * importing test support breaks the tests boundary.
 * @hime5 msch.test.fallow-config.flags-code-only-tests-use
 */
const flagsCodeOnlyTestsUse = Effect.gen(function* flagsCodeOnlyTestsUse() {
  const root = yield* directoryWith(FIXTURE);
  const production = yield* findingsOf(root, ["dead-code"]);

  expect(production).toStrictEqual(
    expect.arrayContaining([
      "unused-file:libs/fixture/src/helper.ts",
      "unused-export:libs/fixture/src/values.ts:2:onlyForTests",
    ]),
  );

  const everything = yield* findingsOf(root, ["dead-code", "--no-production"]);
  const isBoundaryViolation = Str.startsWith("boundary-violation:");

  expect(pipe(everything, Arr.filter(isBoundaryViolation))).toStrictEqual([
    "boundary-violation:libs/fixture/src/index.ts:2:libs/fixture/src/index.ts -> libs/fixture/src/values.test.support.ts (libs -> tests)",
  ]);
});

/**
 * Time allowed for the test that spawns the real fallow binary, which is slower than the default
 * limit.
 * @hime5 msch.test.fallow-config.fallow-timeout
 */
const FALLOW_TIMEOUT = 60_000;

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("fallowOf", (it) => {
  it.effect(
    "the fallow preset, with production on and a tests zone, flags code that only tests use or that production takes from tests",
    () => flagsCodeOnlyTestsUse,
    FALLOW_TIMEOUT,
  );
});

test("derives boundaries only for the workspace groups the repository has", () => {
  expect(boundariesOf(["libs/a", "tools/b", "libs/c", "docs/d"])).toStrictEqual({
    boundaries: {
      zones: [
        { name: "tests", patterns: ["**/*.test.*", "**/*.test.*.*"] },
        { name: "libs", patterns: ["libs/**"] },
        { name: "tools", patterns: ["tools/**"], autoDiscover: ["tools"] },
      ],
      rules: [
        { from: "libs", allow: [] },
        { from: "tools", allow: ["libs"] },
      ],
    },
  });
});

test("leaves boundaries out when the repository has no workspace group", () => {
  expect(boundariesOf(["docs/d"])).toStrictEqual({});
});
