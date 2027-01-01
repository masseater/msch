import { parse } from "@pnpm/deps.path";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { scopeOfName } from "@r_masseater/msch-workspace/registries";
import {
  findWorkspaceProjects,
  readWantedLockfile,
  readWorkspaceManifest,
} from "@r_masseater/pnpm-files/pnpm";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { workspaceOf } from "./declared-dependencies.ts";
import type { Dependency } from "./declared-dependencies.ts";
import type { DependencyRules } from "./settings.ts";

/** @hime5 msch.own-peers.own-scope */
const OWN_SCOPE = scopeOfName(SELF_NAME);

/** @hime5 msch.own-peers.reason */
const REASON = "packages of this scope ask for it as a peer";

/** @hime5 msch.own-peers.package-peers */
type PackagePeers = Readonly<Record<string, readonly string[]>>;

const isOwn = (name: string): boolean =>
  Option.exists(OWN_SCOPE, (scope) => Str.startsWith(scope)(name));

const peersFrom = (
  packages: readonly (readonly [
    string | undefined,
    Readonly<Record<string, string>> | undefined,
  ])[],
): PackagePeers =>
  pipe(
    packages,
    Arr.flatMap(([name, peers]) =>
      pipe(
        Option.fromUndefinedOr(name),
        Option.filter(isOwn),
        Option.map((own) => ({ own, peers: Rec.keys(peers ?? {}) })),
        Option.toArray,
      ),
    ),
    Arr.groupBy(({ own }) => own),
    Rec.map((found) =>
      pipe(
        found,
        Arr.flatMap(({ peers }) => peers),
        Arr.dedupe,
      ),
    ),
  );

/** @internal */
export const ownPeers = Effect.fn(function* ownPeers(root: string) {
  const workspace = yield* Effect.option(readWorkspaceManifest(root));
  const patterns = pipe(
    Option.flatten(workspace),
    Option.flatMap(({ packages }) => Option.fromNullishOr(packages)),
    Option.getOrElse((): readonly string[] => []),
  );
  const projects = yield* Effect.orElseSucceed(findWorkspaceProjects(root, patterns), () => []);
  const lockfile = yield* Effect.option(readWantedLockfile(root));
  const locked = pipe(
    Option.flatten(lockfile),
    Option.flatMap(({ packages }) => Option.fromUndefinedOr(packages)),
    Option.map(Rec.toEntries),
    Option.getOrElse(() => []),
  );
  return peersFrom([
    ...pipe(
      projects,
      Arr.map(({ manifest }) => [manifest.name, manifest.peerDependencies] as const),
    ),
    ...pipe(
      locked,
      Arr.map(([id, { peerDependencies }]) => [parse(id).name, peerDependencies] as const),
    ),
  ]);
});

/** @internal */
export const withOwnPeers = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
  peers: PackagePeers,
): DependencyRules => {
  const asked = pipe(
    dependencies,
    Arr.groupBy(workspaceOf),
    Rec.toEntries,
    Arr.map(([workspace, declared]) => ({
      workspace,
      names: pipe(
        declared,
        Arr.flatMap(({ name }) => peers[name] ?? []),
        Arr.dedupe,
      ),
    })),
    Arr.filter(({ names }) => Arr.isReadonlyArrayNonEmpty(names)),
    Arr.map(
      ({ workspace, names }) =>
        [`${workspace}: ${REASON}`, { workspaces: [workspace], dependencies: names }] as const,
    ),
  );
  return { ...rules, allowed: { ...rules.allowed, ...Rec.fromEntries(asked) } };
};
