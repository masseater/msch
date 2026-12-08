import { layer } from "@effect/vitest";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { RepositoryFiles, nodeRepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { packExportsOf } from "./published-exports.ts";

/** @hime5 msch.test.pack-exports.pack-exports-with Runs the pack export settings for a manifest against the real file access of the repository. */
const packExportsWith = Effect.fn("packExportsWith")(function* packExportsWith(
  manifest: PackageJson,
) {
  const files = yield* RepositoryFiles;
  return packExportsOf({ root: import.meta.dirname, manifest, files });
});

/** @hime5 msch.test.pack-exports.leaves-apps-alone An app with neither an export map nor a bin, which must not gain exports from its build. */
const leavesAppsAlone = Effect.gen(function* leavesAppsAlone() {
  const exports = yield* packExportsWith({ name: "app", private: true });

  expect(exports).toBe(false);
});

/** @hime5 msch.test.pack-exports.keeps-bins-out-of-exports A command-line package, whose bins are built and named in publishConfig but never exported as modules. */
const keepsBinsOutOfExports = Effect.gen(function* keepsBinsOutOfExports() {
  const exports = yield* packExportsWith({ name: "tool", bin: { tool: "./bin/tool.ts" } });

  expect(exports).toMatchObject({ exclude: ["tool"] });
});

layer(nodeRepositoryFiles)("packExportsOf", (it) => {
  it.effect("writes no exports for a package that declares none and no bin", () => leavesAppsAlone);

  it.effect("builds bins without exporting them", () => keepsBinsOutOfExports);
});
