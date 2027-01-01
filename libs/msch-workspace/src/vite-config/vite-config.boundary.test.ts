import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, FileSystem, Layer, Path } from "effect";
import { expect } from "vite-plus/test";

import { viteConfigOf } from "./vite-config.ts";

/** @hime5 msch.test.vite-config.file */
const FILE = "vite.config.ts";

const configWith = (base: string): string => `export default { base: "${base}" };\n`;

const fileWith = Effect.fn(function* fileWith(text: string) {
  const path = yield* Path.Path;
  const root = yield* directoryWith({ [FILE]: text });
  return path.join(root, FILE);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("viteConfigOf", (it) => {
  it.effect("resolves a file once while its text stays the same", () =>
    Effect.gen(function* resolvesOnce() {
      const file = yield* fileWith(configWith("/first/"));
      const first = yield* viteConfigOf(file);
      const second = yield* viteConfigOf(file);

      expect(first.base).toBe("/first/");
      expect(second).toBe(first);
    }),
  );

  it.effect("resolves a file again after its text changes", () =>
    Effect.gen(function* resolvesAgain() {
      const fs = yield* FileSystem.FileSystem;
      const file = yield* fileWith(configWith("/first/"));
      yield* viteConfigOf(file);
      yield* fs.writeFileString(file, configWith("/second/"));
      const changed = yield* viteConfigOf(file);

      expect(changed.base).toBe("/second/");
    }),
  );

  it.effect("names the file that could not be read", () =>
    Effect.gen(function* namesFile() {
      const file = yield* fileWith("export default {;\n");
      const failure = yield* Effect.flip(viteConfigOf(file));

      expect(failure.file).toBe(file);
    }),
  );
});
