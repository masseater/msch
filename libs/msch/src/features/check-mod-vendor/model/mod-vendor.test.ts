import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Array as Arr, Effect, FileSystem, Layer, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkModVendor } from "./mod-vendor.ts";

const PLUGIN = '{ "name": "mod" }\n';
const REGISTER =
  'import { Option } from "./vendor/effect.js";\nexport const register = () => Option.none();\n';

const repositoryWithMod = Effect.gen(function* repositoryWithMod() {
  const root = yield* gitRepositoryWith({
    ".gitignore": "node_modules\n",
    "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
    "package.json": '{ "name": "root", "private": true }\n',
    "plugins/mod/package.json": '{ "name": "mod", "private": true }\n',
    "plugins/mod/.claude-plugin/plugin.json": PLUGIN,
    "plugins/mod/hooks/hooks.json": '{ "modules": ["./register.ts"] }\n',
    "plugins/mod/hooks/register.ts": REGISTER,
  });
  const files = yield* RepositoryFiles;
  const fileSystem = yield* FileSystem.FileSystem;
  const effect = yield* files.realPath(
    files.join(import.meta.dirname, "../../../../node_modules/effect"),
  );
  yield* fileSystem.makeDirectory(files.join(root, "node_modules"), { recursive: true });
  yield* fileSystem.symlink(effect, files.join(root, "node_modules/effect"));
  return root;
});

const rulesOf = (problems: readonly { readonly rule: string }[]): readonly string[] =>
  pipe(
    problems,
    Arr.map(({ rule }) => rule),
  );

const writesTheVendorOnceAndThenPasses = Effect.gen(function* writesTheVendorOnceAndThenPasses() {
  const root = yield* repositoryWithMod;
  const files = yield* RepositoryFiles;
  const first = yield* checkModVendor(root);

  expect(rulesOf(first)).toStrictEqual(["mod-vendor"]);

  const entry = yield* files.readFile(files.join(root, "plugins/mod/hooks/vendor/effect.js"));

  expect(Option.isSome(entry)).toBe(true);

  const types = yield* files.readFile(files.join(root, "plugins/mod/hooks/vendor/effect.d.ts"));

  expect(types).toStrictEqual(Option.some('export * from "effect";\n'));

  const second = yield* checkModVendor(root);

  expect(second).toStrictEqual([]);
});

const removesTheVendorTheModNoLongerImports = Effect.gen(
  function* removesTheVendorTheModNoLongerImports() {
    const root = yield* repositoryWithMod;
    const files = yield* RepositoryFiles;
    yield* checkModVendor(root);
    yield* files.writeFile(
      files.join(root, "plugins/mod/hooks/register.ts"),
      "export const register = () => 1;\n",
    );
    const problems = yield* checkModVendor(root);

    expect(rulesOf(problems)).toStrictEqual(["mod-vendor"]);

    const left = yield* files.walkDirectory(files.join(root, "plugins/mod/hooks/vendor"));
    const remaining = yield* Effect.filter(
      left,
      (name) =>
        files
          .isDirectory(files.join(root, "plugins/mod/hooks/vendor", name))
          .pipe(Effect.map(Option.contains(false))),
      { concurrency: "unbounded" },
    );

    expect(remaining).toStrictEqual([]);
  },
);

layer(Layer.merge(fixtureLayer, nodeServices))("mod vendor", (it) => {
  it.effect(
    "bundles what the mod imports from vendor/effect.js, once",
    () => writesTheVendorOnceAndThenPasses,
  );

  it.effect(
    "removes the vendored files once no source imports them",
    () => removesTheVendorTheModNoLongerImports,
  );
});
