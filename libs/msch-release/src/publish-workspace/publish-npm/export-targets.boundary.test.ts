import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Exit, Layer } from "effect";
import { expect } from "vite-plus/test";

import { checkExportTargets } from "./export-targets.ts";

/** @hime5 msch.test.export-targets.published */
const PUBLISHED =
  '{"name":"x","exports":{".":"./src/app/index.ts"},"publishConfig":{"exports":{".":{"types":"./dist/index.d.ts","default":"./dist/index.js"}}}}';

/** @hime5 msch.test.export-targets.fails-when-names-differ */
const failsWhenTheBuildWroteOtherNames = Effect.gen(function* failsWhenTheBuildWroteOtherNames() {
  const directory = yield* directoryWith({
    "package.json": PUBLISHED,
    "dist/index.d.mts": "",
    "dist/index.mjs": "",
  });
  const exit = yield* Effect.exit(checkExportTargets(directory));

  expect(Exit.isFailure(exit)).toBe(true);
  expect(String(exit)).toContain("./dist/index.d.ts, ./dist/index.js");
});

/** @hime5 msch.test.export-targets.passes-when-targets-exist */
const passesWhenEveryTargetExists = Effect.gen(function* passesWhenEveryTargetExists() {
  const directory = yield* directoryWith({
    "package.json": PUBLISHED,
    "dist/index.d.ts": "",
    "dist/index.js": "",
  });
  const exit = yield* Effect.exit(checkExportTargets(directory));

  expect(Exit.isSuccess(exit)).toBe(true);
});

/** @hime5 msch.test.export-targets.untyped */
const UNTYPED = `{"name":"x","exports":{"./package.json":"./package.json","./styles.css":"./dist/styles.css",".":"./dist/index.mjs","./node":{"import":"./dist/node.mjs"}}}`;

/** @hime5 msch.test.export-targets.fails-without-types */
const failsWhenTheBuildLeftOutTypes = Effect.gen(function* failsWhenTheBuildLeftOutTypes() {
  const directory = yield* directoryWith({
    "package.json": UNTYPED,
    "dist/styles.css": "",
    "dist/index.mjs": "",
    "dist/index.d.mts": "",
    "dist/node.mjs": "",
  });
  const exit = yield* Effect.exit(checkExportTargets(directory));

  expect(Exit.isFailure(exit)).toBe(true);
  expect(String(exit)).toContain("need: ./dist/node.d.mts");
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("published export files", (it) => {
  it.effect(
    "fails when publishConfig.exports names files the build did not write",
    () => failsWhenTheBuildWroteOtherNames,
  );

  it.effect(
    "fails when the build left out the types of an entry point",
    () => failsWhenTheBuildLeftOutTypes,
  );

  it.effect("passes when every published export file exists", () => passesWhenEveryTargetExists);
});
