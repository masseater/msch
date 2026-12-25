import type { optionalPeerNames } from "@r_masseater/kestrion";
import { readPackageJson } from "@r_masseater/kestrion/npm";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { extname } from "pathe";

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.export-targets.pattern */
const PATTERN = "*";

/** @hime5 msch.export-targets.start */
const START = 0;

/** @hime5 msch.export-targets.declaration-extensions */
const DECLARATION_EXTENSIONS: Readonly<Record<string, string>> = {
  ".cjs": ".d.cts",
  ".js": ".d.ts",
  ".mjs": ".d.mts",
};

const taggedError = Schema.TaggedError;

/** @internal */
export class MissingExportTargets extends taggedError<
  MissingExportTargets,
  { readonly brand: unique symbol }
>()("MissingExportTargets", { message: Schema.String }) {}

const singleTarget = (target: string): readonly string[] => {
  if (Str.includes(PATTERN)(target)) {
    return [];
  }
  return [target];
};

interface ExportsCases<Result> {
  readonly string: (target: string) => Result;
  readonly array: (entries: readonly unknown[]) => Result;
  readonly object: (record: Readonly<Record<string, unknown>>) => Result;
  readonly other: () => Result;
}

const foldExports =
  <Result>(cases: ExportsCases<Result>) =>
  (exports: unknown): Result => {
    if (Predicate.isString(exports)) {
      return cases.string(exports);
    }
    if (Arr.isArray(exports)) {
      return cases.array(exports);
    }
    if (Predicate.isReadonlyObject(exports)) {
      return cases.object(exports);
    }
    return cases.other();
  };

/** @internal */
export const exportTargetsOf = (exports: unknown): readonly string[] =>
  foldExports<readonly string[]>({
    string: singleTarget,
    array: Arr.flatMap(exportTargetsOf),
    object: (record) => Arr.flatMap(Rec.values(record), exportTargetsOf),
    other: () => [],
  })(exports);

const declarationBeside = (target: string): readonly string[] => {
  const extension = extname(target);
  const stem = Str.slice(START, target.length - extension.length)(target);
  return pipe(
    Rec.get(DECLARATION_EXTENSIONS, extension),
    Option.map((declaration) => `${stem}${declaration}`),
    Option.toArray,
  );
};

/** @internal */
export const declarationTargetsOf = (exports: unknown): readonly string[] =>
  foldExports<readonly string[]>({
    string: (target) =>
      pipe(
        singleTarget(target),
        Arr.flatMap((file) => declarationBeside(file)),
      ),
    array: Arr.flatMap(declarationTargetsOf),
    object: (record) => {
      if (Rec.has(record, "types")) {
        return [];
      }
      return pipe(
        Rec.values(record),
        Arr.flatMap((one) => declarationTargetsOf(one)),
      );
    },
    other: () => [],
  })(exports);

const publishedExportsOf = (manifest: PackageJson): unknown =>
  pipe(
    Option.fromUndefinedOr(manifest.publishConfig),
    Option.flatMap((config) => Option.fromUndefinedOr(config.exports)),
    Option.orElse(() => Option.fromUndefinedOr(manifest.exports)),
    Option.getOrUndefined,
  );

const neededBy = (exports: unknown): readonly string[] =>
  Arr.dedupe([...exportTargetsOf(exports), ...declarationTargetsOf(exports)]);

const missingMessage = (missing: readonly string[]): string =>
  `The build did not write files that the published exports need: ${Arr.join(missing, ", ")}`;

/** @internal */
export const checkExportTargets = Effect.fn(function* checkExportTargets(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = yield* readPackageJson(directory);
  const missing = yield* Effect.filter(neededBy(publishedExportsOf(manifest)), (target) =>
    Effect.map(fileSystem.exists(path.join(directory, target)), (found) => !found),
  );
  return yield* pipe(
    missing,
    Arr.match({
      onEmpty: () => Effect.void,
      onNonEmpty: (list) =>
        Effect.fail(MissingExportTargets.make({ message: missingMessage(list) })),
    }),
  );
});
