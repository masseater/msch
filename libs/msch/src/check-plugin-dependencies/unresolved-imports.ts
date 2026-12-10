import { isBuiltin } from "node:module";

import { Array as Arr, Effect, Order, String as Str, pipe } from "effect";
import { isAbsolute } from "pathe";
import { rolldown } from "rolldown";
import type { InputOptions, OutputChunk } from "rolldown";

import { bundleErrorDetail } from "#/bundle-error.ts";
import { packageNameOf } from "#/package-name.ts";

/** @hime5 msch.unresolved-imports.drive-letter-length */
const DRIVE_LETTER_LENGTH = 1;

const isWindowsDrivePath = (specifier: string): boolean => {
  const afterDrive = Str.slice(DRIVE_LETTER_LENGTH)(specifier);
  return Str.startsWith(":/")(afterDrive) || Str.startsWith(":\\")(afterDrive);
};

const isNotAPackage = (specifier: string): boolean =>
  Str.startsWith(".")(specifier) ||
  Str.startsWith("/")(specifier) ||
  isAbsolute(specifier) ||
  isWindowsDrivePath(specifier);

/** @internal */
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
        !isNotAPackage(specifier) && !isBuiltin(specifier) && !Arr.contains(emitted, specifier),
    ),
    Arr.map(packageNameOf),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );
};

const isChunk = (item: { readonly type: string }): item is OutputChunk => item.type === "chunk";

const optionsFor = (entries: readonly string[]): InputOptions => ({
  input: [...entries],
  platform: "node",
  logLevel: "silent",
  treeshake: false,
  external: (specifier: string): boolean => isBuiltin(specifier),
});

/** @internal */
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
