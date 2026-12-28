import { isBuiltin } from "node:module";

import { bundleErrorDetail } from "@r_masseater/msch-workspace/bundle-error";
import { packageNameOf } from "@r_masseater/msch-workspace/package-name";
import { Array as Arr, Effect, Order, Predicate, String as Str, pipe } from "effect";
import { isAbsolute } from "pathe";
import { rolldown } from "rolldown";
import type { InputOptions, OutputChunk } from "rolldown";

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

const isNativeAddon = Str.endsWith(".node");

/** @hime5 msch.unresolved-imports.unresolved-code */
const UNRESOLVED_CODE = "UNRESOLVED_IMPORT";

const loaded = (chunks: readonly OutputChunk[]): readonly string[] => {
  const emitted = pipe(
    chunks,
    Arr.map(({ fileName }) => fileName),
  );
  return pipe(
    chunks,
    Arr.flatMap((chunk) => chunk.imports),
    Arr.filter((specifier) => !Arr.contains(emitted, specifier)),
  );
};

const unresolvedIn = (
  chunks: readonly OutputChunk[],
  unresolvable: readonly string[],
): readonly string[] =>
  pipe(
    loaded(chunks),
    Arr.filter(
      (specifier) =>
        Arr.contains(unresolvable, specifier) && !isNotAPackage(specifier) && !isBuiltin(specifier),
    ),
    Arr.map(packageNameOf),
    Arr.dedupe,
    Arr.sortBy(Order.String),
  );

const isChunk = (item: { readonly type: string }): item is OutputChunk => item.type === "chunk";

const optionsFor = (
  entries: readonly string[],
  record: (specifier: string) => void,
): InputOptions => ({
  input: [...entries],
  platform: "node",
  logLevel: "warn",
  onLog: (_level, log): void => {
    if (log.code === UNRESOLVED_CODE && Predicate.isString(log.exporter)) {
      record(log.exporter);
    }
  },
  treeshake: false,
  external: (specifier: string): boolean => isBuiltin(specifier) || isNativeAddon(specifier),
});

/** @internal */
export const unresolvedFrom = (
  entries: readonly string[],
): Effect.Effect<readonly string[], string> =>
  Effect.suspend(() => {
    const unresolvable: string[] = [];
    const record = (specifier: string): void => {
      unresolvable.push(specifier);
    };
    return Effect.acquireUseRelease(
      Effect.tryPromise({
        try: () => rolldown(optionsFor(entries, record)),
        catch: bundleErrorDetail,
      }),
      (bundle) =>
        Effect.tryPromise({
          try: () => bundle.generate({ format: "esm" }),
          catch: bundleErrorDetail,
        }),
      (bundle) => Effect.promise(() => bundle.close()),
    ).pipe(
      Effect.map(({ output }) => unresolvedIn(pipe(output, Arr.filter(isChunk)), unresolvable)),
    );
  });
