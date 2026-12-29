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
import { expect } from "vite-plus/test";

import { boundariesOf, fallowOf } from "./fallow.config.ts";

const workspacePackage = (name: string): string =>
  `{ "name": "${name}", "private": true, "type": "module", "exports": { ".": "./src/index.ts" } }`;

/** @hime5 msch.test.fallow-config.sample-source */
const SAMPLE_SOURCE = "export const sample = 1;\n";

/** @hime5 msch.test.fallow-config.fixture */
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
    'import { used } from "./values.ts";\nimport { fixtureValue } from "./values.test.fixture.ts";\nexport const answer = used + fixtureValue;\n',
  "libs/fixture/src/values.ts":
    "export const used = 1;\nexport const onlyForTests = 2;\n/** @internal */\nexport const internalOnlyForTests = 5;\n",
  "libs/fixture/src/helper.ts": "export const testHelper = 3;\n",
  "libs/fixture/src/values.test.fixture.ts": "export const fixtureValue = 4;\n",
  "libs/fixture/src/values.test.ts":
    'import { internalOnlyForTests, onlyForTests } from "./values.ts";\nimport { testHelper } from "./helper.ts";\nexport const sum = onlyForTests + internalOnlyForTests + testHelper;\n',
};

/** @hime5 msch.test.fallow-config.repository-fallow */
const REPOSITORY_FALLOW = {
  production: true,
  ...boundariesOf(["apps/sample", "tools/sample", "infra/sample", "libs/fixture"]),
};

const writeConfig = Effect.fn(function* writeConfig(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = path.join(root, "fallow.config.json");
  const text = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(
    fallowOf([REPOSITORY_FALLOW]),
  );
  yield* fs.writeFileString(config, text);
  return config;
});

const findingsOf = Effect.fn(function* findingsOf(root: string, args: readonly string[]) {
  const path = yield* Path.Path;
  const repository = path.resolve(import.meta.dirname, "..", "..", "..", "..");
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

/** @hime5 msch.test.fallow-config.flags-code-only-tests-use */
const flagsCodeOnlyTestsUse = Effect.gen(function* flagsCodeOnlyTestsUse() {
  const root = yield* directoryWith(FIXTURE);
  const production = yield* findingsOf(root, ["dead-code"]);

  expect(production).toStrictEqual(
    expect.arrayContaining([
      "unused-file:libs/fixture/src/helper.ts",
      "unused-export:libs/fixture/src/values.ts:2:onlyForTests",
      "unused-export:libs/fixture/src/values.ts:4:internalOnlyForTests",
    ]),
  );

  const architecture = yield* findingsOf(root, ["architecture", "--no-production"]);
  const isBoundaryViolation = Str.startsWith("boundary-violation:");

  expect(pipe(architecture, Arr.filter(isBoundaryViolation))).toStrictEqual([
    "boundary-violation:libs/fixture/src/index.ts:2:libs/fixture/src/index.ts -> libs/fixture/src/values.test.fixture.ts (libs -> tests)",
  ]);
});

/** @hime5 msch.test.fallow-config.plugin-fixture */
const PLUGIN_FIXTURE: Readonly<Record<string, string>> = {
  "package.json":
    '{ "name": "plugins", "private": true, "type": "module", "devDependencies": { "@r_masseater/agent-effect-plugins": "1.0.0", "vite-plus": "1.0.0" } }',
  "vite.config.ts":
    'import { defineConfig } from "vite-plus";\nexport default defineConfig({ test: { projects: [{ test: { name: "root", include: ["src/**/*.test.ts"] } }] } });\n',
  "plugins/sample/hooks/values.test.ts": SAMPLE_SOURCE,
};

/** @hime5 msch.test.fallow-config.keeps-plugin-tests */
const keepsPluginTests = Effect.gen(function* keepsPluginTests() {
  const root = yield* directoryWith(PLUGIN_FIXTURE);
  const found = yield* findingsOf(root, ["dead-code", "--no-production"]);

  expect(found).not.toContain("unused-file:plugins/sample/hooks/values.test.ts");
});

/** @hime5 msch.test.fallow-config.fallow-timeout */
const FALLOW_TIMEOUT = 60_000;

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("fallowOf", (it) => {
  it.effect(
    "the fallow preset, with production on and a tests zone, flags code that only tests use or that production takes from tests",
    () => flagsCodeOnlyTestsUse,
    FALLOW_TIMEOUT,
  );

  it.effect(
    "the tests of plugins are entry points, though the root Vitest projects do not list them",
    () => keepsPluginTests,
    FALLOW_TIMEOUT,
  );
});
