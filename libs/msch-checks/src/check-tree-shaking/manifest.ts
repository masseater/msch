import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { STACK_CATALOG } from "@r_masseater/msch-vocabulary";
import type { packedWorkspaces } from "@r_masseater/msch-workspace/package";
import { entryNameOf } from "@r_masseater/msch-workspace/package";
import { runtimeDependencyNames } from "@r_masseater/pnpm-files";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { always, never } from "./consumer-bundle.ts";
import type { BundleScope, Effectful } from "./consumer-bundle.ts";

type PackedWorkspace = Effect.Success<ReturnType<typeof packedWorkspaces>>[number];

type PackageJson = Parameters<typeof optionalPeerNames>[0];

/** @hime5 msch.manifest.side-effects-declaration */
export type SideEffectsDeclaration =
  | { readonly kind: "pure" }
  | { readonly kind: "unclaimed" }
  | { readonly kind: "listed"; readonly entries: ReadonlySet<string> };

/** @hime5 msch.manifest.declared */
export interface Declared {
  readonly effectful: Effectful;
  readonly declaration: SideEffectsDeclaration;
}

export const listedEntriesOf = (declaration: SideEffectsDeclaration): ReadonlySet<string> => {
  if (declaration.kind === "listed") {
    return declaration.entries;
  }
  return new Set();
};

/** @hime5 msch.manifest.locator */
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

/** @hime5 msch.manifest.declaration */
export interface Declaration {
  readonly declared: unknown;
  readonly locator: Locator;
}

export const declaredBy = ({ declared, locator }: Declaration): Declared => {
  if (declared === false) {
    return { effectful: never, declaration: { kind: "pure" } };
  }
  if (!isFileList(declared)) {
    return { effectful: always, declaration: { kind: "unclaimed" } };
  }
  const sources = listedSources(declared, locator);
  return {
    effectful: (id) => sources.has(id),
    declaration: { kind: "listed", entries: sources },
  };
};

/** @hime5 msch.manifest.located-manifest */
export interface LocatedManifest {
  readonly file: string;
  readonly source: string;
  readonly manifest: PackageJson;
}

export const locatedManifest = Effect.fn(function* locatedManifest(workspace: PackedWorkspace) {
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

/** @hime5 msch.manifest.scoped */
export interface Scoped {
  readonly manifest: PackageJson;
  readonly workspace: PackedWorkspace;
}

export const bundleScopeOf = ({ manifest, workspace }: Scoped): BundleScope => ({
  declared: runtimeDependencyNames(manifest),
  bundled: workspace.alwaysBundle,
  external: workspace.neverBundle,
});

export const stackPackagesOf = ({ devDependencies }: PackageJson): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(devDependencies),
    Option.map(Rec.filter((specifier) => specifier === STACK_CATALOG)),
    Option.map(Rec.keys),
    Option.getOrElse((): readonly string[] => []),
  );
