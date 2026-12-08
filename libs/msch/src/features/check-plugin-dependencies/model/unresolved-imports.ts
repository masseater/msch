import { isBuiltin } from "node:module";

import { Array as Arr, Effect, Order, pipe } from "effect";
import { rolldown } from "rolldown";
import type { InputOptions, OutputChunk } from "rolldown";

import { bundleErrorDetail } from "#/shared/lib/bundle-error.ts";
import { packageNameOf } from "#/shared/lib/package-name.ts";

/**
 * Recognizes a relative or absolute import, which names a file rather than a package.
 * @hime5 msch.unresolved-imports.not-a-package
 */
const NOT_A_PACKAGE = /^(?:\.|\/|[A-Za-z]:[\\/])/u;

/**
 * Lists the packages a bundle still imports, which a plugin cannot load because it ships without
 * dependencies.
 * @internal
 */
export const unresolvedIn = (chunks: readonly OutputChunk[]): readonly string[] => {
  const emitted = pipe(
    chunks,
    Arr.map(({ fileName }) => fileName),
  );
  return pipe(
    chunks,
    Arr.flatMap((chunk) => chunk.imports),
    Arr.filter(
      (specifier) =>
        !NOT_A_PACKAGE.test(specifier) &&
        !isBuiltin(specifier) &&
        !Arr.contains(emitted, specifier),
    ),
    Arr.map(packageNameOf),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
};

/** Keeps the code chunks of a bundle output and drops its assets. */
const isChunk = (item: { readonly type: string }): item is OutputChunk => item.type === "chunk";

/**
 * Bundles a plugin's entries without shaking trees and leaves only Node built-ins external, so
 * every other import shows up.
 */
const optionsFor = (entries: readonly string[]): InputOptions => ({
  input: [...entries],
  platform: "node",
  logLevel: "silent",
  treeshake: false,
  external: (specifier: string): boolean => isBuiltin(specifier),
});

/**
 * Bundles a plugin's entries and reports the package imports left unresolved.
 * @internal
 */
export const unresolvedFrom = (
  entries: readonly string[],
): Effect.Effect<readonly string[], string> =>
  Effect.acquireUseRelease(
    Effect.tryPromise({ try: () => rolldown(optionsFor(entries)), catch: bundleErrorDetail }),
    (bundle) =>
      Effect.tryPromise({
        try: () => bundle.generate({ format: "esm" }),
        catch: bundleErrorDetail,
      }),
    (bundle) => Effect.promise(() => bundle.close()),
  ).pipe(Effect.map(({ output }) => unresolvedIn(pipe(output, Arr.filter(isChunk)))));
