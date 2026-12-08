import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { readPackageJson } from "@r_masseater/node-repo/kestrion/npm";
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

/** @hime5 msch.export-targets.pattern Wildcard marking a subpath pattern target, which names no single file to check. */
const PATTERN = "*";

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

/** @internal */
export interface ExportsCases<Result> {
  readonly string: (target: string) => Result;
  readonly array: (entries: readonly unknown[]) => Result;
  readonly object: (record: Readonly<Record<string, unknown>>) => Result;
  readonly other: () => Result;
}

/** @internal */
export const foldExports =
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

const publishedExportsOf = (manifest: PackageJson): unknown =>
  pipe(
    Option.fromUndefinedOr(manifest.publishConfig),
    Option.flatMap((config) => Option.fromUndefinedOr(config.exports)),
    Option.orElse(() => Option.fromUndefinedOr(manifest.exports)),
    Option.getOrUndefined,
  );

const missingMessage = (missing: readonly string[]): string =>
  `The published exports point to files the build did not write: ${Arr.join(missing, ", ")}`;

/** @internal */
export const checkExportTargets = Effect.fn("publish.checkExportTargets")(
  function* checkExportTargets(directory: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const manifest = yield* readPackageJson(directory);
    const missing = yield* Effect.filter(exportTargetsOf(publishedExportsOf(manifest)), (target) =>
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
  },
);
