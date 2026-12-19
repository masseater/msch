import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import type { PublishedFile } from "#/package/index.ts";
import { scopeOfName } from "#/registries.ts";

/** @internal */
export const sameScope = (requirer: string, target: string): boolean =>
  Option.exists(scopeOfName(requirer), (scope) =>
    Option.exists(scopeOfName(target), (other) => other === scope),
  );

/**
 * @hime5 msch.installed-manifests.node-modules
 * @internal
 */
export const NODE_MODULES = "node_modules";

/**
 * @hime5 msch.installed-manifests.peers
 * @internal
 */
export type Peers = Readonly<Record<string, string>>;

/**
 * @hime5 msch.installed-manifests.installed
 * @internal
 */
export interface InstalledManifest {
  readonly directory: string;
  readonly manifest: PackageJson;
}

/** @internal */
export type PublishedEntry = Pick<PublishedFile, "entry" | "manifest">;

const isOptional = (manifest: PackageJson, peer: string): boolean =>
  pipe(
    Option.fromUndefinedOr(manifest.peerDependenciesMeta),
    Option.flatMap(Rec.get(peer)),
    Option.exists((meta) => meta.optional === true),
  );

/** @internal */
export const requiredPeersOf = (manifest: PackageJson): Peers =>
  pipe(
    Option.fromUndefinedOr(manifest.peerDependencies),
    Option.getOrElse((): Peers => ({})),
    Rec.filter((_range, peer) => !isOptional(manifest, peer)),
  );

/** @internal */
export const siblingsMapOf = (
  found: readonly PublishedEntry[],
): ReadonlyMap<string, PublishedEntry> =>
  new Map(
    pipe(
      found,
      Arr.flatMap((item) =>
        pipe(
          Option.fromUndefinedOr(item.manifest.name),
          Option.map((name) => [name, item] as const),
          Option.toArray,
        ),
      ),
    ),
  );

/** @internal */
export const firstInstalled = Effect.fn("firstInstalled")(function* firstInstalled(
  directories: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const results = yield* Effect.forEach(
    directories,
    (directory) =>
      files.readFile(files.join(directory, PACKAGE_JSON_FILE)).pipe(
        Effect.map((text) =>
          pipe(
            text,
            Option.flatMap(decodePackageJson),
            Option.map((manifest): InstalledManifest => ({ directory, manifest })),
          ),
        ),
      ),
    { concurrency: 1 },
  );
  return pipe(Arr.getSomes(results), Arr.head);
});

/** @internal */
export const nearDirectories = Effect.fn("nearDirectories")(function* nearDirectories(
  listedDirectory: string,
  listed: string,
  name: string,
) {
  const files = yield* RepositoryFiles;
  const real = yield* files.realPath(listedDirectory);
  const up = pipe(
    Str.split(listed, "/"),
    Arr.map(() => ".."),
  );
  const store = files.resolve(real, ...up);
  return [files.join(real, NODE_MODULES, name), files.join(store, name)];
});

/** @internal */
export const resolveInstalled = Effect.fn("resolveInstalled")(function* resolveInstalled(
  name: string,
  directories: readonly string[],
  siblings: ReadonlyMap<string, PublishedEntry>,
) {
  const files = yield* RepositoryFiles;
  const sibling = Option.fromUndefinedOr(siblings.get(name));
  if (Option.isSome(sibling)) {
    return Option.some<InstalledManifest>({
      directory: files.dirname(sibling.value.entry.file),
      manifest: sibling.value.manifest,
    });
  }
  return yield* firstInstalled(directories);
});
