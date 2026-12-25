import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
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

layer(fixtureLayer)("library", (it) => {
  it.effect("builds the exports a group names on their own", () => splitsGroups);

  it.effect("rejects a group that names no export and no bin", () => rejectsUnknownSubpaths);
});
