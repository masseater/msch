import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import baselineRules from "./baseline-rules.ts";
import decisionRules from "./decision-rules.ts";
import { library } from "./define-library/index.ts";
import lintRules from "./define-lint-rules/index.ts";
import { lockedCache } from "./locked-inputs.ts";
import oracleRules from "./oracle-rules/index.ts";

/** @hime5 msch.test.public-subpaths.empty */
const EMPTY = 0;

/** @hime5 msch.test.public-subpaths.bin-manifest */
const BIN_MANIFEST = `{
  "name": "@r_masseater/sample-cli",
  "bin": { "msch": "./bin/msch.ts" },
  "exports": { ".": "./src/index.ts" },
  "files": ["dist"]
}\n`;

/** @hime5 msch.test.public-subpaths.builds-bin-without-cli-export */
const buildsBinWithoutCliExport = Effect.gen(function* buildsBinWithoutCliExport() {
  const directory = yield* directoryWith({
    "package.json": BIN_MANIFEST,
    "src/index.ts": "export const answer = 42;\n",
    "bin/msch.ts": "export const run = 1;\n",
  });
  const packs = yield* Effect.tryPromise({
    try: () => library({ directory }),
    catch: String,
  });

  expect(packs).toMatchObject([
    {
      entry: { index: "src/index.ts", msch: "bin/msch.ts" },
      exports: { bin: { msch: "bin/msch.ts" }, exclude: ["msch"] },
    },
  ]);
});

/** @hime5 msch.test.public-subpaths.locks-cache-inputs */
const locksCacheInputs = Effect.sync(() => {
  expect(lockedCache()).toStrictEqual({
    input: [
      { auto: true },
      "node_modules/.cache/msch/locked-inputs.lock",
      { pattern: "!node_modules/.cache/msch/locked-inputs.fingerprint", base: "workspace" },
      { pattern: "!pnpm-lock.yaml", base: "workspace" },
      { pattern: "!node_modules/.pnpm/lock.yaml", base: "workspace" },
      { pattern: "!node_modules/.pnpm-workspace-state-v1.json", base: "workspace" },
      { pattern: "!pnpm-workspace.yaml", base: "workspace" },
    ],
  });
});

/** @hime5 msch.test.public-subpaths.exports-rule-plugins */
const exportsRulePlugins = Effect.sync(() => {
  const plugins = [baselineRules, decisionRules, lintRules, oracleRules];

  expect(
    pipe(
      plugins,
      Arr.map((plugin) => ({
        name: plugin.meta.name,
        hasRules: Rec.keys(plugin.rules).length > EMPTY,
      })),
    ),
  ).toStrictEqual([
    { name: baselineRules.meta.name, hasRules: true },
    { name: decisionRules.meta.name, hasRules: true },
    { name: "msch-lint", hasRules: true },
    { name: "msch-oracle", hasRules: true },
  ]);
});

layer(fixtureLayer)("public subpaths", (it) => {
  it.effect(
    "builds a bin-only entry without requiring a ./cli export subpath",
    () => buildsBinWithoutCliExport,
  );

  it.effect(
    "returns locked cache inputs excluding lockfiles and install state",
    () => locksCacheInputs,
  );

  it.effect("exports default oxlint plugins with metadata and rules", () => exportsRulePlugins);
});
