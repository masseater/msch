import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { lint } from "@r_masseater/wism";
import type { Diagnostic, WismError } from "@r_masseater/wism";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { expect } from "vite-plus/test";

import { structureOf } from "./structure.config.ts";

/**
 * Structure config of a repository with a sliced app and a tool, each holding a Rust crate.
 * @hime5 msch.test.structure-config.config
 */
const CONFIG = structureOf({
  members: ["apps/plugin", "tools/cli"],
  plugins: [],
  kinds: { "apps/plugin": "vertical-slice-architecture" },
  ignorePatterns: [],
});

/** Writes the files into a temporary repository and lints them with the config, as rule and path pairs. */
const lintTree = (
  tree: Readonly<Record<string, string>>,
): Effect.Effect<readonly string[], WismError | PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* fixture() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped();
    yield* Effect.forEach(
      Rec.toEntries(tree),
      ([name, text]) =>
        Effect.gen(function* write() {
          const file = path.join(root, name);
          yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
          yield* fileSystem.writeFileString(file, text);
        }),
      { concurrency: 1 },
    );
    const diagnostics: readonly Diagnostic[] = yield* lint({
      root,
      files: Rec.keys(tree),
      config: CONFIG,
    });
    return pipe(
      diagnostics,
      Arr.map(({ rule, path: file }) => `${rule} ${file}`),
    );
  }).pipe(Effect.scoped);

/**
 * A sliced app whose Rust crate shares its src folder with the TypeScript slices.
 * @hime5 msch.test.structure-config.app-crate
 */
const APP_CRATE = {
  "apps/plugin/package.json": `{ "name": "plugin" }`,
  "apps/plugin/Cargo.toml": `[package]\nname = "plugin"\n`,
  "apps/plugin/src/app/build-command.ts": "export const build = 1;\n",
  "apps/plugin/src/lib.rs": "mod app;\n",
  "apps/plugin/src/app/mod.rs": "pub struct Plugin;\n",
};

/**
 * A tool whose Rust crate is laid out as a module tree.
 * @hime5 msch.test.structure-config.tool-crate
 */
const TOOL_CRATE = {
  "tools/cli/package.json": `{ "name": "cli" }`,
  "tools/cli/Cargo.toml": `[package]\nname = "cli"\n`,
  "tools/cli/src/main.rs": "mod app;\n",
  "tools/cli/src/app/mod.rs": "pub fn run() {}\n",
};

layer(nodeServices)("structureOf", (it) => {
  it.effect("lays out a crate inside an app in the same layers as the app's TypeScript", () =>
    Effect.gen(function* appCrate() {
      const found = yield* lintTree(APP_CRATE);

      expect(found).toStrictEqual([]);
    }),
  );

  it.effect("keeps a crate outside the apps a module tree", () =>
    Effect.gen(function* toolCrate() {
      const found = yield* lintTree(TOOL_CRATE);

      expect(found).toContain("structure/layered-tree tools/cli/src/app");
    }),
  );
});
