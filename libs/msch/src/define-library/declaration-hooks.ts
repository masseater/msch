import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import type { PackUserConfig } from "vite-plus/pack";

type Hooks = Exclude<NonNullable<PackUserConfig["hooks"]>, (...args: never) => unknown>;

type Built = Parameters<NonNullable<Hooks["build:done"]>>[0];

/** @hime5 msch.declaration-hooks.extensions */
const EXTENSIONS = [".d.ts", ".d.mts", ".d.cts"];

export const isDeclaration = (file: string): boolean =>
  pipe(
    EXTENSIONS,
    Arr.some((extension) => Str.endsWith(extension)(file)),
  );

const checkBuilt = Effect.fn(function* checkBuilt(
  directory: string,
  chunks: readonly Built["chunks"][number][],
) {
  const declarations = pipe(
    chunks,
    Arr.map(({ outDir, fileName }) => `${outDir}/${fileName}`),
    Arr.filter(isDeclaration),
  );
  if (Arr.isReadonlyArrayNonEmpty(declarations)) {
    const { brokenDeclarations } = yield* Effect.promise(() => import("./broken-declarations.ts"));
    yield* brokenDeclarations(directory, declarations);
  }
});

export const declarationHooks = (directory: string): Hooks => ({
  "build:done": ({ chunks }): Promise<void> =>
    Effect.runPromise(
      checkBuilt(directory, chunks).pipe(Effect.scoped, Effect.provide(nodeRepositoryFiles)),
    ),
});
