import { optionalPeerNames } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import { findPackageJson } from "@r_masseater/node-repo/kestrion/node";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { SELF_NAME } from "#/shared/config/index.ts";
import { installedManifest, readManifest } from "#/shared/package/index.ts";

import { overrideKeysOf, workspaceOverrides } from "./override-resolution.ts";
import type { OverrideKey, Overrides } from "./override-resolution.ts";

/** @hime5 msch.removed-peers.rule Rule id for a pnpm override that removes a peer msch's dependencies require. */
const RULE: RuleName = "removed-peer";

/** @hime5 msch.removed-peers.workspace-file Workspace file whose overrides are checked and reported on. */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** @hime5 msch.removed-peers.removed Override value pnpm reads as removing a dependency. */
const REMOVED = "-";

/** @hime5 msch.removed-peers.parent-separator Separator between a parent package and its dependency in an override key. */
const PARENT_SEPARATOR = ">";

/** @hime5 msch.removed-peers.version-separator Separator between a package name and its version range in an override selector. */
const VERSION_SEPARATOR = "@";

/** @hime5 msch.removed-peers.scoped-start Offset past a scope's leading at sign, so it is not taken for the version separator. */
const SCOPED_START = 1;

/** @internal */
export interface RequiredPeer {
  readonly peer: string;
  readonly dependent: string;
}

const packageNameOf = (selector: string): string =>
  pipe(
    Str.indexOf(VERSION_SEPARATOR)(Str.slice(SCOPED_START)(selector)),
    Option.match({
      onNone: () => selector,
      onSome: (index) => Str.takeLeft(selector, index + SCOPED_START),
    }),
  );

interface Removal {
  readonly key: string;
  readonly target: string;
  readonly parent: Option.Option<string>;
}

const removalOf = (key: string): Option.Option<Removal> =>
  Arr.matchRight(Str.split(key, PARENT_SEPARATOR), {
    onEmpty: () => Option.none<Removal>(),
    onNonEmpty: (parents, target) =>
      Option.some({
        key,
        target: packageNameOf(target),
        parent: pipe(Arr.last(parents), Option.map(packageNameOf)),
      }),
  });

const removesPeer =
  ({ target, parent }: Removal) =>
  ({ peer, dependent }: RequiredPeer): boolean =>
    peer === target &&
    Option.match(parent, { onNone: () => true, onSome: (name) => name === dependent });

interface Removals {
  readonly file: string;
  readonly source: string;
  readonly overrides: Overrides;
}

const isRemoval = (value: string): boolean => value === REMOVED;

const problemAt =
  (file: string, { key, line, column }: OverrideKey) =>
  ({ peer, dependent }: RequiredPeer): Problem => ({
    file,
    line,
    column,
    rule: RULE,
    message: `msch runs ${dependent}, which needs ${peer} as a peer, so removing ${peer} with the override ${key} breaks msch. Remove the override.`,
  });

const removalsIn = (overrides: Overrides): Overrides => pipe(overrides, Rec.filter(isRemoval));

const firstRemovedPeer =
  (peers: readonly RequiredPeer[]) =>
  (removal: Removal): Option.Option<RequiredPeer> =>
    pipe(peers, Arr.findFirst(removesPeer(removal)));

const removedPeerProblems =
  (peers: readonly RequiredPeer[]) =>
  ({ file, source, overrides }: Removals): readonly Problem[] =>
    pipe(
      overrideKeysOf(source)(removalsIn(overrides)),
      Arr.flatMap((located) =>
        pipe(
          removalOf(located.key),
          Option.flatMap(firstRemovedPeer(peers)),
          Option.map(problemAt(file, located)),
          Option.toArray,
        ),
      ),
    );

const requiredPeersOf = (dependent: string, manifest: PackageJson): readonly RequiredPeer[] =>
  pipe(
    Rec.keys(manifest.peerDependencies ?? {}),
    Arr.difference(optionalPeerNames(manifest)),
    Arr.map((peer) => ({ peer, dependent })),
  );

const mschPeers = Effect.fn("mschPeers")(function* mschPeers() {
  const files = yield* RepositoryFiles;
  const own = findPackageJson(SELF_NAME, import.meta.url);
  if (Option.isNone(own)) {
    return [];
  }
  const manifest = yield* readManifest(files.dirname(own.value));
  const dependencies = pipe(
    manifest,
    Option.map(({ dependencies: held }) => Rec.keys(held ?? {})),
    Option.getOrElse((): readonly string[] => []),
  );
  const found = yield* Effect.forEach(
    dependencies,
    (dependency) =>
      Effect.map(installedManifest(dependency, own.value), (installed) =>
        pipe(
          installed,
          Option.map((held) => requiredPeersOf(dependency, held)),
          Option.getOrElse((): readonly RequiredPeer[] => []),
        ),
      ),
    { concurrency: 1 },
  );
  return Arr.flatten(found);
});

/** @internal */
export const checkRemovedPeers = Effect.fn("checkRemovedPeers")(function* checkRemovedPeers(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const overrides = yield* workspaceOverrides(root);
  if (!pipe(Rec.values(overrides), Arr.some(isRemoval))) {
    return [];
  }
  const file = files.join(root, WORKSPACE_FILE);
  const source = yield* files.readFile(file);
  const peers = yield* mschPeers();
  return removedPeerProblems(peers)({
    file,
    source: Option.getOrElse(source, () => ""),
    overrides,
  });
});
