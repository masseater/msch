import { run } from "@r_masseater/node-repo/process";
import { findPackageJson } from "@r_masseater/pnpm-files/node";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option } from "effect";
import { dirname, join } from "pathe";

/** @hime5 msch.patch-effect-lint.package */
const PACKAGE = "@effect/tsgo";

/** @hime5 msch.patch-effect-lint.entry */
const ENTRY = "dist/effect-tsgo.cjs";

/** @hime5 msch.patch-effect-lint.typescript-manifest */
const TYPESCRIPT_MANIFEST = "node_modules/typescript/package.json";

const typescriptFlag = Effect.fn(function* typescriptFlag(root: string) {
  const files = yield* RepositoryFiles;
  const installed = yield* files.readFile(files.join(root, TYPESCRIPT_MANIFEST));
  return Option.match(installed, {
    onNone: () => "--no-typescript",
    onSome: () => "--typescript",
  });
});

/** @internal */
export const patchEffectLint = Effect.fn(function* patchEffectLint(root: string) {
  const manifest = yield* Effect.fromOption(findPackageJson(PACKAGE, import.meta.url));
  const typescript = yield* typescriptFlag(root);
  yield* run("node", [join(dirname(manifest), ENTRY), "patch", "--oxlint", "--tsrs", typescript], {
    show: true,
    cwd: root,
  });
});
