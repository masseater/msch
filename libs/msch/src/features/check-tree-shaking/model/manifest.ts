import { PACKAGE_JSON_FILE, runtimeDependencyNames } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { STACK_CATALOG, entryNameOf } from "#/shared/package/index.ts";
import type { PackedWorkspace } from "#/shared/package/index.ts";

import { always, never } from "./consumer-bundle.ts";
import type { BundleScope, Effectful } from "./consumer-bundle.ts";

/**
 * What a package's sideEffects field says: which modules count as effectful, the files it lists,
 * whether it covers everything and whether it was set at all.
 */
export interface Declared {
  readonly effectful: Effectful;
  readonly entries: ReadonlySet<string>;
  readonly complete: boolean;
  readonly claimed: boolean;
}

/**
 * A packed workspace and a way to resolve paths in it, used to map sideEffects entries to source
 * files.
 */
export interface Locator {
  readonly workspace: PackedWorkspace;
  readonly join: (target: string) => string;
}

/** Recognizes a sideEffects value given as a list of files. */
const isFileList = Schema.is(Schema.Array(Schema.String));

/** Source files of the pack entries that produce a published target path. */
const sourcesOf = (workspace: PackedWorkspace, target: string): readonly string[] =>
  pipe(
    workspace.packEntries,
    Arr.filter((entry) => entry.name === entryNameOf(target)),
    Arr.map((entry) => entry.source),
  );

/** Every source and published path that a sideEffects file list names. */
const listedSources = (declared: readonly string[], { workspace, join }: Locator): Set<string> =>
  new Set(
    pipe(
      declared,
      Arr.flatMap((target) => Arr.append(sourcesOf(workspace, target), join(target))),
    ),
  );

/** A raw sideEffects value with the locator that resolves its paths. */
export interface Declaration {
  readonly declared: unknown;
  readonly locator: Locator;
}

/**
 * Interprets a sideEffects value: false means nothing is effectful, a file list marks those files,
 * anything else keeps every module.
 */
export const declaredBy = ({ declared, locator }: Declaration): Declared => {
  if (declared === false) {
    return { effectful: never, entries: new Set(), complete: true, claimed: true };
  }
  if (!isFileList(declared)) {
    return { effectful: always, entries: new Set(), complete: false, claimed: false };
  }
  const sources = listedSources(declared, locator);
  return {
    effectful: (id) => sources.has(id),
    entries: sources,
    complete: false,
    claimed: true,
  };
};

/** A decoded package.json together with its path and text for placing findings. */
export interface LocatedManifest {
  readonly file: string;
  readonly source: string;
  readonly manifest: PackageJson;
}

/**
 * Reads and decodes the package.json of a workspace, yielding nothing when it is missing or
 * invalid.
 */
export const locatedManifest = Effect.fn("locatedManifest")(function* locatedManifest(
  workspace: PackedWorkspace,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(workspace.directory, PACKAGE_JSON_FILE);
  const text = yield* files.readFile(file);
  return pipe(
    text,
    Option.flatMap((source) =>
      pipe(
        decodePackageJson(source),
        Option.map((manifest): LocatedManifest => ({ file, source, manifest })),
      ),
    ),
  );
});

/** A manifest with its packed workspace, the input for deciding what a bundle keeps external. */
export interface Scoped {
  readonly manifest: PackageJson;
  readonly workspace: PackedWorkspace;
}

/**
 * Derives the external and force-bundled packages from a manifest's runtime dependencies and the
 * workspace setting.
 */
export const bundleScopeOf = ({ manifest, workspace }: Scoped): BundleScope => ({
  declared: runtimeDependencyNames(manifest),
  bundled: workspace.alwaysBundle,
});

/**
 * Dev dependencies taken from the stack catalog, which every consumer of the package already has.
 */
export const stackPackagesOf = ({ devDependencies }: PackageJson): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(devDependencies),
    Option.map(Rec.filter((specifier) => specifier === STACK_CATALOG)),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
  );
