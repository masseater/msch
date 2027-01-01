import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { build as bundled } from "rolldown";
import { build } from "vite-plus/pack";
import { expect } from "vite-plus/test";

import { library } from "./library.ts";

/** @hime5 msch.test.library.manifest */
const MANIFEST = `{
  "name": "tool",
  "exports": { ".": "./src/index.ts", "./util": "./src/util.ts" }
}\n`;

const entriesWith = Effect.fn(function* entriesWith(subpath: string) {
  const directory = yield* directoryWith({
    "package.json": MANIFEST,
    "src/index.ts": "export const one = 1;\n",
    "src/util.ts": "export const two = 2;\n",
  });
  const packs = yield* Effect.tryPromise({
    try: () => library({ directory, groups: [{ subpaths: [subpath] }] }),
    catch: String,
  });
  return pipe(
    packs,
    Arr.map(({ entry }) => entry),
  );
});

/** @hime5 msch.test.library.splits-groups */
const splitsGroups = Effect.gen(function* splitsGroups() {
  const entries = yield* entriesWith("./util");

  expect(entries).toStrictEqual([{ index: "src/index.ts" }, { util: "src/util.ts" }]);
});

/** @hime5 msch.test.library.rejects-unknown-subpaths */
const rejectsUnknownSubpaths = Effect.gen(function* rejectsUnknownSubpaths() {
  const failure = yield* Effect.flip(entriesWith("./utill"));

  expect(failure).toContain("name ./utill, which is no export or bin");
  expect(failure).toContain("It builds ., ./util.");
});

/** @hime5 msch.test.library.layers-settings */
const layersSettings = Effect.gen(function* layersSettings() {
  const directory = yield* directoryWith({
    "package.json": MANIFEST,
    "src/index.ts": "export const one = 1;\n",
    "src/util.ts": "export const two = 2;\n",
  });
  const packs = yield* Effect.promise(() =>
    library({
      directory,
      dts: true,
      publint: { level: "error" },
      outputOptions: { banner: "#!/usr/bin/env node" },
      deps: { neverBundle: ["a"] },
      groups: [
        {
          subpaths: ["./util"],
          dts: false,
          outputOptions: { comments: { legal: false } },
          deps: { neverBundle: ["b"] },
        },
      ],
    }),
  );

  expect(packs).toMatchObject([
    {
      platform: "node",
      dts: { generator: "tsrs" },
      publint: { strict: true, level: "error" },
      outputOptions: { banner: "#!/usr/bin/env node", comments: { jsdoc: false } },
      deps: { neverBundle: ["a"] },
    },
    {
      platform: "node",
      dts: false,
      publint: false,
      outputOptions: {
        banner: "#!/usr/bin/env node",
        comments: { jsdoc: false, legal: false },
      },
      deps: { neverBundle: ["a", "b"] },
    },
  ]);
});

/** @hime5 msch.test.library.shared-module-files */
const SHARED_MODULE_FILES = {
  "package.json": `{
  "name": "tool",
  "type": "module",
  "exports": {
    "./a": "./src/a.ts",
    "./b": "./src/b.ts",
    "./c": "./src/c.ts",
    "./d": "./src/d.ts"
  }
}\n`,
  "src/shared.ts": `export const first = (): string => "first text";
export const second = (): string => "second text";\n`,
  "src/a.ts": 'import { first } from "./shared.ts";\nexport const a = first();\n',
  "src/b.ts": 'import { first } from "./shared.ts";\nexport const b = first();\n',
  "src/c.ts": 'import { second } from "./shared.ts";\nexport const c = second();\n',
  "src/d.ts": 'import { second } from "./shared.ts";\nexport const d = second();\n',
  "consumer.js": `import { a } from "./dist/a.mjs";
import { b } from "./dist/b.mjs";
import { c } from "./dist/c.mjs";
import { d } from "./dist/d.mjs";
console.log(a, b, c, d);\n`,
};

/** @hime5 msch.test.library.keeps-shared-chunks-apart */
const keepsSharedChunksApart = Effect.gen(function* keepsSharedChunksApart() {
  const files = yield* RepositoryFiles;
  const directory = yield* directoryWith(SHARED_MODULE_FILES);
  const packs = yield* Effect.promise(() =>
    library({
      directory,
      dts: false,
      publint: false,
      groups: [{ subpaths: ["./c", "./d"], platform: "neutral" }],
    }),
  );
  yield* Effect.forEach(
    packs,
    (pack) =>
      Effect.promise(() =>
        build({ ...pack, exports: false, cwd: directory, config: false, clean: false }),
      ),
    { concurrency: 1, discard: true },
  );
  const { output } = yield* Effect.promise(() =>
    bundled({ input: files.join(directory, "consumer.js"), write: false }),
  );
  const [{ code }] = output;

  expect(code).toContain("first text");
  expect(code).toContain("second text");
});

layer(fixtureLayer)("library", (it) => {
  it.effect("builds the exports a group names on their own", () => splitsGroups);

  it.effect(
    "keeps apart the chunks of two groups that use different parts of one module",
    () => keepsSharedChunksApart,
  );

  it.effect(
    "layers the settings of the library and of a group over the defaults key by key, and takes true as the default",
    () => layersSettings,
  );

  it.effect("rejects a group that names no export and no bin", () => rejectsUnknownSubpaths);
});
