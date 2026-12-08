import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { PackUserConfig } from "vite-plus/pack";
import type { ExportsOptions, RolldownChunk } from "vite/pack";

import { isSource, relativeOf, sourceBinsOf } from "./entries.ts";

export interface Publishing {
  readonly built: (target: string) => string;
  readonly shipped: (target: string) => boolean;
}

/** @hime5 msch.published-exports.relative-prefix Prefix every package-relative export target starts with. */
const RELATIVE_PREFIX = "./";

/** @hime5 msch.published-exports.types-condition Export condition whose target becomes a declaration file. */
const TYPES_CONDITION = "types";

/** @hime5 msch.published-exports.root-condition Condition key used for top-level targets of the export map. */
const ROOT_CONDITION = ".";

/** @hime5 msch.published-exports.built-extension Matches a built JavaScript extension and captures its module kind. */
const BUILT_EXTENSION = /\.(?<kind>[cm]?)js$/u;

/** @hime5 msch.published-exports.declaration-extension Replacement that turns a built file name into its matching declaration file name. */
const DECLARATION_EXTENSION = ".d.$<kind>ts";

/** @hime5 msch.published-exports.manifest-target Package manifest target, which every package ships. */
const MANIFEST_TARGET = "./package.json";

/** @hime5 msch.published-exports.wildcard-tail Cuts a subpath pattern at its wildcard to get the directory it covers. */
const WILDCARD_TAIL = /\*.*$/u;

/** @hime5 msch.published-exports.directory-separator Separator used to tell a shipped directory from a name that only starts the same. */
const DIRECTORY_SEPARATOR = "/";

const isEntryOf =
  (source: string) =>
  (chunk: RolldownChunk): boolean =>
    chunk.type === "chunk" && chunk.isEntry && chunk.facadeModuleId === source;

const builtTargetOf =
  (root: string, chunks: readonly RolldownChunk[], files: RepositoryFiles["Service"]) =>
  (target: string): string => {
    const source = files.join(root, relativeOf(target));
    return pipe(
      chunks,
      Arr.findFirst(isEntryOf(source)),
      Option.map(
        ({ outDir, fileName }) =>
          `${RELATIVE_PREFIX}${files.relative(root, files.join(outDir, fileName))}`,
      ),
      Option.getOrElse(() => target),
    );
  };

const isShippedBy =
  (shipped: readonly string[]) =>
  (target: string): boolean => {
    const path = relativeOf(Str.replace(WILDCARD_TAIL, "")(target));
    return (
      target === MANIFEST_TARGET ||
      pipe(
        shipped,
        Arr.some(
          (entry) => path === entry || Str.startsWith(`${entry}${DIRECTORY_SEPARATOR}`)(path),
        ),
      )
    );
  };

const builtFor = (publishing: Publishing, condition: string, target: string): string => {
  const built = publishing.built(target);
  if (condition === TYPES_CONDITION) {
    return Str.replace(BUILT_EXTENSION, DECLARATION_EXTENSION)(built);
  }
  return built;
};

const publishedTarget =
  (publishing: Publishing, condition: string) =>
  (held: unknown): Option.Option<unknown> => {
    if (Predicate.isString(held)) {
      if (isSource(held)) {
        return Option.some(builtFor(publishing, condition, held));
      }
      return Option.liftPredicate(held, publishing.shipped);
    }
    if (!Predicate.isObject(held)) {
      return Option.some(held);
    }
    const kept = pipe(
      held,
      Rec.map((value, key) => publishedTarget(publishing, key)(value)),
      Rec.getSomes,
    );
    return Option.liftPredicate(kept, Predicate.not(Rec.isEmptyRecord));
  };

const binOf = (manifest: PackageJson): Exclude<ExportsOptions["bin"], undefined> => {
  const bins = sourceBinsOf(manifest);
  if (Arr.isReadonlyArrayEmpty(bins)) {
    return false;
  }
  return Rec.fromEntries(bins);
};

export interface ExportsSource {
  readonly root: string;
  readonly manifest: PackageJson;
  readonly files: RepositoryFiles["Service"];
}

export interface ExportsInput {
  readonly generated: Readonly<Record<string, unknown>>;
  readonly written: unknown;
  readonly isPublish: boolean;
  readonly publishing: Publishing;
}

/** @internal */
export const exportsFor = ({
  generated,
  written,
  isPublish,
  publishing,
}: ExportsInput): Readonly<Record<string, unknown>> => {
  if (!Predicate.isObject(written)) {
    return generated;
  }
  if (!isPublish) {
    return written;
  }
  return pipe(written, Rec.map(publishedTarget(publishing, ROOT_CONDITION)), Rec.getSomes);
};

const exportsOf = ({ root, manifest, files }: ExportsSource): ExportsOptions => ({
  devExports: true,
  inlinedDependencies: false,
  bin: binOf(manifest),
  exclude: pipe(
    sourceBinsOf(manifest),
    Arr.map(([command]) => command),
  ),
  customExports: (generated, { pkg, chunks, isPublish }) =>
    exportsFor({
      generated,
      written: pkg.exports,
      isPublish,
      publishing: {
        built: builtTargetOf(root, chunks.es ?? [], files),
        shipped: isShippedBy(pkg.files ?? []),
      },
    }),
});

export const packExportsOf = (source: ExportsSource): PackUserConfig["exports"] => {
  if (
    Predicate.isUndefined(source.manifest.exports) &&
    Arr.isReadonlyArrayEmpty(sourceBinsOf(source.manifest))
  ) {
    return false;
  }
  return exportsOf(source);
};
