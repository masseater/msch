import { PACKAGE_JSON_FILE, runtimeDependencyNames } from "@r_masseater/masseater-utils/kestrion";
import type { PackageJson } from "@r_masseater/masseater-utils/kestrion";
import { decodePackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { STACK_CATALOG, entryNameOf } from "#/entities/package/index.ts";
import type { PackedWorkspace } from "#/entities/package/index.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

import { always, never } from "./consumer-bundle.ts";
import type { BundleScope, Effectful } from "./consumer-bundle.ts";

export interface Declared {
  readonly effectful: Effectful;
  readonly entries: ReadonlySet<string>;
  readonly complete: boolean;
  readonly claimed: boolean;
}

export interface Locator {
  readonly workspace: PackedWorkspace;
  readonly join: (target: string) => string;
}

const isFileList = Schema.is(Schema.Array(Schema.String));

const sourcesOf = (workspace: PackedWorkspace, target: string): readonly string[] =>
  pipe(
    workspace.packEntries,
    Arr.filter((entry) => entry.name === entryNameOf(target)),
    Arr.map((entry) => entry.source),
  );

const listedSources = (declared: readonly string[], { workspace, join }: Locator): Set<string> =>
  new Set(
    pipe(
      declared,
      Arr.flatMap((target) => Arr.append(sourcesOf(workspace, target), join(target))),
    ),
  );

export interface Declaration {
  readonly declared: unknown;
  readonly locator: Locator;
}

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

export interface LocatedManifest {
  readonly file: string;
  readonly source: string;
  readonly manifest: PackageJson;
}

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

export interface Scoped {
  readonly manifest: PackageJson;
  readonly workspace: PackedWorkspace;
}

export const bundleScopeOf = ({ manifest, workspace }: Scoped): BundleScope => ({
  declared: runtimeDependencyNames(manifest),
  bundled: workspace.alwaysBundle,
});

export const stackPackagesOf = ({ devDependencies }: PackageJson): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(devDependencies),
    Option.map(Rec.filter((specifier) => specifier === STACK_CATALOG)),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
  );
