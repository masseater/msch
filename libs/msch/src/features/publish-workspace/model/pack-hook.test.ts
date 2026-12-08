import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Schema } from "effect";
import { expect } from "vite-plus/test";

import { LOCKABLE_PLUGIN, WIDEN_RANGES } from "./pack-hook.ts";

/** pnpm hook that rewrites a manifest before a package is packed. */
type BeforePacking = (manifest: Readonly<Record<string, unknown>>) => unknown;

/** Recognizes a value usable as the pack hook. */
const isBeforePacking = (value: unknown): value is BeforePacking => typeof value === "function";

/** Shape of a pnpmfile module exporting a beforePacking hook. */
const HookModule = Schema.Struct({
  hooks: Schema.Struct({ beforePacking: Schema.declare(isBeforePacking) }),
});

/** Writes a hook source to a file and loads its hooks. */
const hooksOf = Effect.fn("hooksOf")(function* hooksOf(source: string) {
  const files = yield* RepositoryFiles;
  const directory = yield* directoryWith({ "hook.mjs": source });
  const file = files.join(directory, "hook.mjs");
  const loaded = yield* Effect.promise((): Promise<unknown> => import(file));
  const { hooks } = yield* Schema.decodeUnknownEffect(HookModule)(loaded);
  return hooks;
});

/**
 * The lockable plugin hook keeps exact dependency versions and drops dev dependencies.
 * @hime5 msch.test.pack-hook.keeps-plugin-versions-exact
 */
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

/**
 * The widening hook turns exact dependency and peer versions into caret ranges and leaves the rest.
 * @hime5 msch.test.pack-hook.widens-exact-versions
 */
const widensExactVersions = Effect.gen(function* widensExactVersions() {
  const hooks = yield* hooksOf(WIDEN_RANGES);

  expect(
    hooks.beforePacking({
      name: "x",
      dependencies: {
        exact: "1.2.3",
        pre: "1.0.0-rc.5-ab785fc",
        range: ">=2.0.0",
        git: "github:a/b",
      },
      peerDependencies: { peer: "4.1.4" },
      optionalDependencies: { native: "1.2.3" },
    }),
  ).toStrictEqual({
    name: "x",
    dependencies: {
      exact: "^1.2.3",
      pre: "^1.0.0-rc.5-ab785fc",
      range: ">=2.0.0",
      git: "github:a/b",
    },
    peerDependencies: { peer: "^4.1.4" },
    optionalDependencies: { native: "1.2.3" },
  });
});

layer(fixtureLayer)("widened ranges", (it) => {
  it.effect(
    "widens exact dependencies and peers to caret ranges and leaves the rest",
    () => widensExactVersions,
  );

  it.effect(
    "keeps a plugin's dependencies exact and drops its devDependencies",
    () => keepsPluginVersionsExact,
  );
});
