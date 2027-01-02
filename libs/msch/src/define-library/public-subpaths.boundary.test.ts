import { layer } from "@effect/vitest";
import baselineRules from "@r_masseater/msch-oxlint/baseline-rules";
import decisionRules from "@r_masseater/msch-oxlint/decision-rules";
import lintRules from "@r_masseater/msch-oxlint/define-lint-rules";
import oracleRules from "@r_masseater/msch-oxlint/oracle-rules";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";
import { expect } from "vite-plus/test";

import { lockedCache } from "#/locked-inputs/index.ts";

import { library } from "./index.ts";

/** @hime5 msch.test.public-subpaths.vacant */
const VACANT = 0;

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
  const first = lockedCache();
  const second = lockedCache();

  expect(first.input).not.toBe(second.input);
  expect(first).toStrictEqual({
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
        hasRules: Rec.keys(plugin.rules).length > VACANT,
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
