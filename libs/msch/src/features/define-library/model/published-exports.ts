import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { PackUserConfig } from "vite-plus/pack";
import type { ExportsOptions, RolldownChunk } from "vite/pack";

import { isSource, relativeOf, sourceBinsOf } from "./entries.ts";

/** How a library build maps a source export to its built file and which paths the package ships. */
export interface Publishing {
  readonly built: (target: string) => string;
  readonly shipped: (target: string) => boolean;
}

/**
 * Prefix every package-relative export target starts with.
 * @hime5 msch.published-exports.relative-prefix
 */
const RELATIVE_PREFIX = "./";

/**
 * Export condition whose target becomes a declaration file.
 * @hime5 msch.published-exports.types-condition
 */
const TYPES_CONDITION = "types";

/**
 * Condition key used for top-level targets of the export map.
 * @hime5 msch.published-exports.root-condition
 */
const ROOT_CONDITION = ".";

/**
 * Matches a built JavaScript extension and captures its module kind.
 * @hime5 msch.published-exports.built-extension
 */
const BUILT_EXTENSION = /\.(?<kind>[cm]?)js$/u;

/**
 * Replacement that turns a built file name into its matching declaration file name.
 * @hime5 msch.published-exports.declaration-extension
 */
const DECLARATION_EXTENSION = ".d.$<kind>ts";

/**
 * Package manifest target, which every package ships.
 * @hime5 msch.published-exports.manifest-target
 */
const MANIFEST_TARGET = "./package.json";

/**
 * Cuts a subpath pattern at its wildcard to get the directory it covers.
 * @hime5 msch.published-exports.wildcard-tail
 */
const WILDCARD_TAIL = /\*.*$/u;

/**
 * Separator used to tell a shipped directory from a name that only starts the same.
 * @hime5 msch.published-exports.directory-separator
 */
const DIRECTORY_SEPARATOR = "/";

/** Tells whether a build chunk is the entry built from a given source file. */
const isEntryOf =
  (source: string) =>
  (chunk: RolldownChunk): boolean =>
    chunk.type === "chunk" && chunk.isEntry && chunk.facadeModuleId === source;

/** Finds the file the build wrote for a source target, keeping the target when none was built. */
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

/** Tells whether a target lies under one of the paths the package files list. */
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

/** Gives the built file for a source, or its declaration for a types condition. */
const builtFor = (publishing: Publishing, condition: string, target: string): string => {
  const built = publishing.built(target);
  if (condition === TYPES_CONDITION) {
    return Str.replace(BUILT_EXTENSION, DECLARATION_EXTENSION)(built);
  }
  return built;
};

/**
 * Rewrites an export entry for publishing, pointing sources at built files and dropping unshipped
 * targets.
 */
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

/** Gives the commands built from source bins, or none when the package has no bin. */
const binOf = (manifest: PackageJson): Exclude<ExportsOptions["bin"], undefined> => {
  const bins = sourceBinsOf(manifest);
  if (Arr.isReadonlyArrayEmpty(bins)) {
    return false;
  }
  return Rec.fromEntries(bins);
};

/** Library package a build reads its export map from. */
export interface ExportsSource {
  readonly root: string;
  readonly manifest: PackageJson;
  readonly files: RepositoryFiles["Service"];
}

/** Generated and written exports and the build facts that decide which one is published. */
export interface ExportsInput {
  readonly generated: Readonly<Record<string, unknown>>;
  readonly written: unknown;
  readonly isPublish: boolean;
  readonly publishing: Publishing;
}

/**
 * Decides the export map: generated when none is written, source while developing, and built files
 * when publishing.
 * @internal
 */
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

/**
 * Export options for the library build, keeping the written export map and building every source
 * bin without exporting it as a module.
 */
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

/**
 * Pack settings for `exports`, off for a package that declares no export map and no bin written in TypeScript, such as an app or a plugin, because it publishes no module.
 */
export const packExportsOf = (source: ExportsSource): PackUserConfig["exports"] => {
  if (
    Predicate.isUndefined(source.manifest.exports) &&
    Arr.isReadonlyArrayEmpty(sourceBinsOf(source.manifest))
  ) {
    return false;
  }
  return exportsOf(source);
};
