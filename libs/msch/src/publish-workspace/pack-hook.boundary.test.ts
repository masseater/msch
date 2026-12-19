import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Schema } from "effect";
import { expect } from "vite-plus/test";

import { LOCKABLE_PLUGIN, WIDEN_RANGES } from "./pack-hook.ts";

/** @hime5 msch.test.pack-hook.before-packing */
type BeforePacking = (manifest: Readonly<Record<string, unknown>>) => unknown;

const isBeforePacking = (value: unknown): value is BeforePacking => typeof value === "function";

/** @hime5 msch.test.pack-hook.hook-module */
const HookModule = Schema.Struct({
  hooks: Schema.Struct({ beforePacking: Schema.declare(isBeforePacking) }),
});

const hooksOf = Effect.fn("hooksOf")(function* hooksOf(source: string) {
  const files = yield* RepositoryFiles;
  const directory = yield* directoryWith({ "hook.mjs": source });
  const file = files.join(directory, "hook.mjs");
  const loaded = yield* Effect.promise((): Promise<unknown> => import(file));
  const { hooks } = yield* Schema.decodeUnknownEffect(HookModule)(loaded);
  return hooks;
});

/** @hime5 msch.test.pack-hook.widens-unscoped-package */
const widensUnscopedPackage = Effect.gen(function* widensUnscopedPackage() {
  const hooks = yield* hooksOf(WIDEN_RANGES);

  expect(
    hooks.beforePacking({
      name: "x",
      dependencies: { exact: "1.2.3", "@a/b": "1.0.0" },
      peerDependencies: { "@a/c": "2.0.0" },
    }),
  ).toStrictEqual({
    name: "x",
    dependencies: { exact: "^1.2.3", "@a/b": "^1.0.0" },
    peerDependencies: { "@a/c": "^2.0.0" },
  });
});

/** @hime5 msch.test.pack-hook.keeps-plugin-versions-exact */
const keepsPluginVersionsExact = Effect.gen(function* keepsPluginVersionsExact() {
  const hooks = yield* hooksOf(LOCKABLE_PLUGIN);

  expect(
    hooks.beforePacking({
      name: "x",
      dependencies: { exact: "1.2.3" },
      devDependencies: { sibling: "0.0.0" },
    }),
  ).toStrictEqual({ name: "x", dependencies: { exact: "1.2.3" } });
});

/** @hime5 msch.test.pack-hook.widens-exact-versions */
const widensExactVersions = Effect.gen(function* widensExactVersions() {
  const hooks = yield* hooksOf(WIDEN_RANGES);

  expect(
    hooks.beforePacking({
      name: "@own/x",
      dependencies: {
        "@own/sibling": "0.4.1",
        "@other/library": "2.0.0",
        exact: "1.2.3",
        pre: "1.0.0-rc.5-ab785fc",
        range: ">=2.0.0",
        git: "github:a/b",
      },
      peerDependencies: { peer: "4.1.4", "@own/host": "0.9.0" },
      optionalDependencies: { native: "1.2.3" },
    }),
  ).toStrictEqual({
    name: "@own/x",
    dependencies: {
      "@own/sibling": "0.4.1",
      "@other/library": "^2.0.0",
      exact: "^1.2.3",
      pre: "^1.0.0-rc.5-ab785fc",
      range: ">=2.0.0",
      git: "github:a/b",
    },
    peerDependencies: { peer: "^4.1.4", "@own/host": "0.9.0" },
    optionalDependencies: { native: "1.2.3" },
  });
});

layer(fixtureLayer)("widened ranges", (it) => {
  it.effect(
    "widens exact dependencies and peers of other scopes to caret ranges and keeps its own scope exact",
    () => widensExactVersions,
  );

  it.effect("widens every exact version of an unscoped package", () => widensUnscopedPackage);

  it.effect(
    "keeps a plugin's dependencies exact and drops its devDependencies",
    () => keepsPluginVersionsExact,
  );
});
