import { DECLARATION_EXTENSIONS } from "@r_masseater/glossary";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import type { PackUserConfig } from "vite-plus/pack";

type Hooks = Exclude<NonNullable<PackUserConfig["hooks"]>, (...args: never) => unknown>;

type Built = Parameters<NonNullable<Hooks["build:done"]>>[0];

export const isDeclaration = (file: string): boolean =>
  pipe(
    DECLARATION_EXTENSIONS,
    Arr.some((extension) => Str.endsWith(extension)(file)),
  );

const isEntry = (chunk: Built["chunks"][number]): boolean =>
  chunk.type === "chunk" && chunk.isEntry;

const pathOf = ({ outDir, fileName }: Built["chunks"][number]): string => `${outDir}/${fileName}`;

const checkBuilt = Effect.fn(function* checkBuilt(
  directory: string,
  chunks: readonly Built["chunks"][number][],
) {
  const declarations = pipe(
    chunks,
    Arr.filter(({ fileName }) => isDeclaration(fileName)),
  );
  if (Arr.isReadonlyArrayNonEmpty(declarations)) {
    const { brokenDeclarations } = yield* Effect.promise(() => import("./broken-declarations.ts"));
    yield* brokenDeclarations(directory, {
      files: pipe(declarations, Arr.map(pathOf)),
      entries: pipe(declarations, Arr.filter(isEntry), Arr.map(pathOf)),
    });
  }
});

export const declarationHooks = (directory: string): Hooks => ({
  "build:done": ({ chunks }): Promise<void> =>
    Effect.runPromise(
      checkBuilt(directory, chunks).pipe(Effect.scoped, Effect.provide(nodeRepositoryFiles)),
    ),
});
