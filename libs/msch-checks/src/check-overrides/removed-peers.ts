import { PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { optionalPeerNames } from "@r_masseater/pnpm-files";
import { findPackageJson } from "@r_masseater/pnpm-files/node";
import { installedManifest, readManifest } from "@r_masseater/repo-kit/package-dependencies";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { overrideKeysOf, workspaceOverrides } from "./override-resolution.ts";
import type { OverrideKey, Overrides } from "./override-resolution.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.removed-peers.rule */
const RULE: RuleName = "removed-peer";

/** @hime5 msch.removed-peers.removed */
const REMOVED = "-";

/** @hime5 msch.removed-peers.parent-separator */
const PARENT_SEPARATOR = ">";

/** @hime5 msch.removed-peers.version-separator */
const VERSION_SEPARATOR = "@";

/** @hime5 msch.removed-peers.scoped-start */
const SCOPED_START = 1;

/**
 * @hime5 msch.removed-peers.required-peer
 * @internal
 */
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

/** @hime5 msch.removed-peers.removal */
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

/** @hime5 msch.removed-peers.removals */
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

const mschPeers = Effect.fn(function* mschPeers(ownManifest?: string) {
  const files = yield* RepositoryFiles;
  const own = Option.match(Option.fromUndefinedOr(ownManifest), {
    onNone: () => findPackageJson(SELF_NAME, import.meta.url),
    onSome: Option.some,
  });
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
export const checkRemovedPeers = Effect.fn(function* checkRemovedPeers(
  root: string,
  ownManifest?: string,
) {
  const files = yield* RepositoryFiles;
  const overrides = yield* workspaceOverrides(root);
  if (!pipe(Rec.values(overrides), Arr.some(isRemoval))) {
    return [];
  }
  const file = files.join(root, PNPM_WORKSPACE_FILE);
  const source = yield* files.readFile(file);
  const peers = yield* mschPeers(ownManifest);
  return removedPeerProblems(peers)({
    file,
    source: Option.getOrElse(source, () => ""),
    overrides,
  });
});
