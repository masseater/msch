import { layer } from "@effect/vitest";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { packExportsOf } from "./published-exports.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.test.pack-exports.pack-exports-with */
const packExportsWith = Effect.fn(function* packExportsWith(manifest: PackageJson) {
  const files = yield* RepositoryFiles;
  return packExportsOf({ root: import.meta.dirname, manifest, files });
});

/** @hime5 msch.test.pack-exports.leaves-apps-alone */
const leavesAppsAlone = Effect.gen(function* leavesAppsAlone() {
  const exports = yield* packExportsWith({ name: "app", private: true });

  expect(exports).toBe(false);
});

/** @hime5 msch.test.pack-exports.keeps-bins-out-of-exports */
const keepsBinsOutOfExports = Effect.gen(function* keepsBinsOutOfExports() {
  const exports = yield* packExportsWith({ name: "tool", bin: { tool: "./bin/tool.ts" } });

  expect(exports).toMatchObject({ exclude: ["tool"] });
});

layer(nodeRepositoryFiles)("packExportsOf", (it) => {
  it.effect("writes no exports for a package that declares none and no bin", () => leavesAppsAlone);

  it.effect("builds bins without exporting them", () => keepsBinsOutOfExports);
});
