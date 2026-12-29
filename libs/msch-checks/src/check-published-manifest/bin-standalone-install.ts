import { NODE_MODULES_DIRECTORY, DEPENDENCY_SECTION } from "@r_masseater/glossary";
import type { scanPublishedManifests } from "@r_masseater/msch-workspace/package";
import { entryOffsetIn } from "@r_masseater/msch-workspace/package";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import semver from "semver";

import {
  nearDirectories,
  requiredPeersOf,
  resolveInstalled,
  sameScope,
  siblingsMapOf,
} from "./installed-manifests.ts";
import type { InstalledManifest, PublishedEntry } from "./installed-manifests.ts";
import { quotedNameIndex } from "./private-dependency.ts";

type PublishedFile = Parameters<Parameters<typeof scanPublishedManifests>[1]>[0];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.bin-standalone-install.rule */
const RULE: RuleName = "bin-standalone-install";

/** @hime5 msch.bin-standalone-install.workspace-prefix */
const WORKSPACE_PREFIX = "workspace:";

/** @hime5 msch.bin-standalone-install.own-scope-sign */
const OWN_SCOPE_SIGN = "~";

/** @hime5 msch.bin-standalone-install.other-scope-sign */
const OTHER_SCOPE_SIGN = "^";

/** @hime5 msch.bin-standalone-install.catalog-prefix */
const CATALOG_PREFIX = "catalog:";

/** @hime5 msch.bin-standalone-install.concurrency */
const READ_CONCURRENCY = 4;

/** @hime5 msch.bin-standalone-install.step */
const STEP = 1;

/**
 * @hime5 msch.bin-standalone-install.constraint
 * @internal
 */
export interface StandaloneConstraint {
  readonly requirer: string;
  readonly listed: string;
  readonly target: string;
  readonly range: string;
}

/**
 * @hime5 msch.bin-standalone-install.conflict
 * @internal
 */
export interface StandaloneConflict {
  readonly target: string;
  readonly left: StandaloneConstraint;
  readonly right: StandaloneConstraint;
}

const hasBinEntries = (bin: PackageJson["bin"]): boolean => {
  if (Predicate.isUndefined(bin)) {
    return false;
  }
  if (Predicate.isString(bin)) {
    return Str.isNonEmpty(bin);
  }
  return Arr.isReadonlyArrayNonEmpty(Rec.keys(bin));
};

/** @internal */
export const hasPublishedBin = (manifest: PackageJson): boolean =>
  hasBinEntries(manifest.bin) ||
  Option.exists(Option.fromUndefinedOr(manifest.publishConfig), ({ bin }) => hasBinEntries(bin));

const normalizeWorkspace = (
  rest: string,
  installedVersion: Option.Option<string>,
): Option.Option<string> => {
  if (rest === "^" || rest === "~") {
    return pipe(
      installedVersion,
      Option.map((version) => `${rest}${version}`),
    );
  }
  if (rest === "*") {
    return pipe(
      installedVersion,
      Option.map((version) => `${OWN_SCOPE_SIGN}${version}`),
    );
  }
  return Option.some(rest);
};

/** @internal */
export const normalizeSpecifier = (
  specifier: string,
  installedVersion: Option.Option<string>,
  ownScope: boolean,
): Option.Option<string> => {
  if (Str.startsWith(WORKSPACE_PREFIX)(specifier)) {
    return normalizeWorkspace(Str.slice(WORKSPACE_PREFIX.length)(specifier), installedVersion);
  }
  if (!Str.startsWith(CATALOG_PREFIX)(specifier)) {
    return Option.some(specifier);
  }
  const sign = Bool.match(ownScope, {
    onTrue: () => OWN_SCOPE_SIGN,
    onFalse: () => OTHER_SCOPE_SIGN,
  });
  return pipe(
    installedVersion,
    Option.map((version) => `${sign}${version}`),
  );
};

const isConflictingPair = (left: StandaloneConstraint, right: StandaloneConstraint): boolean => {
  if (left.requirer === right.requirer && left.range === right.range) {
    return false;
  }
  if (semver.validRange(left.range) === null || semver.validRange(right.range) === null) {
    return false;
  }
  return !semver.intersects(left.range, right.range);
};

const conflictsWithLeft = (
  left: StandaloneConstraint,
  rest: readonly StandaloneConstraint[],
): readonly StandaloneConflict[] =>
  pipe(
    rest,
    Arr.filter((right) => isConflictingPair(left, right)),
    Arr.map((right): StandaloneConflict => ({ target: left.target, left, right })),
  );

const conflictsInGroup = (group: readonly StandaloneConstraint[]): readonly StandaloneConflict[] =>
  pipe(
    group,
    Arr.flatMap((left, index) => conflictsWithLeft(left, Arr.drop(group, index + STEP))),
  );

const sameConflict = (first: StandaloneConflict, second: StandaloneConflict): boolean =>
  first.target === second.target &&
  first.left.requirer === second.left.requirer &&
  first.left.range === second.left.range &&
  first.right.requirer === second.right.requirer &&
  first.right.range === second.right.range;

/** @internal */
export const standaloneConflictsOf = (
  constraints: readonly StandaloneConstraint[],
): readonly StandaloneConflict[] => {
  const byTarget = new Map<string, StandaloneConstraint[]>();
  for (const constraint of constraints) {
    const existing = byTarget.get(constraint.target);
    if (Predicate.isUndefined(existing)) {
      byTarget.set(constraint.target, [constraint]);
    } else {
      existing.push(constraint);
    }
  }
  return pipe(
    Arr.fromIterable(byTarget.values()),
    Arr.flatMap(conflictsInGroup),
    Arr.dedupeWith(sameConflict),
  );
};

const topLevelEntriesOf = (manifest: PackageJson): readonly (readonly [string, string])[] => [
  ...Rec.toEntries(manifest.dependencies ?? {}),
  ...Rec.toEntries(requiredPeersOf(manifest)),
];

const versionOf = (resolved: Option.Option<InstalledManifest>): Option.Option<string> =>
  pipe(
    resolved,
    Option.flatMap(({ manifest }) => Option.fromUndefinedOr(manifest.version)),
  );

const publishedRange =
  (requirer: string, target: string) =>
  (rawRange: string, resolved: Option.Option<InstalledManifest>): Option.Option<string> =>
    normalizeSpecifier(rawRange, versionOf(resolved), sameScope(requirer, target));

/** @hime5 msch.bin-standalone-install.walk-step */
interface WalkStep {
  readonly currentName: string;
  readonly listed: string;
  readonly installed: InstalledManifest;
}

const makePeerWalker = (
  binDirectory: string,
  siblings: ReadonlyMap<string, PublishedEntry>,
  ownName: string,
): {
  readonly collected: readonly StandaloneConstraint[];
  readonly push: (constraint: StandaloneConstraint) => void;
  readonly walk: (step: WalkStep) => Effect.Effect<void, never, RepositoryFiles>;
} => {
  const visited = new Set<string>([ownName]);
  const collected: StandaloneConstraint[] = [];
  const push = (constraint: StandaloneConstraint): void => {
    collected.push(constraint);
  };
  const walk = ({
    currentName,
    listed,
    installed,
  }: WalkStep): Effect.Effect<void, never, RepositoryFiles> =>
    Effect.gen(function* walkRequiredPeers() {
      if (visited.has(currentName)) {
        return;
      }
      visited.add(currentName);
      const files = yield* RepositoryFiles;
      const peers = Rec.toEntries(requiredPeersOf(installed.manifest));
      yield* Effect.forEach(
        peers,
        ([peerName, rawRange]) =>
          Effect.gen(function* inspectPeer() {
            const near = yield* nearDirectories(installed.directory, currentName, peerName);
            const resolved = yield* resolveInstalled(
              peerName,
              [files.join(binDirectory, NODE_MODULES_DIRECTORY, peerName), ...near],
              siblings,
            );
            const normalized = publishedRange(currentName, peerName)(rawRange, resolved);
            if (Option.isSome(normalized)) {
              push({ requirer: currentName, listed, target: peerName, range: normalized.value });
            }
            if (Option.isSome(resolved)) {
              yield* walk({ currentName: peerName, listed, installed: resolved.value });
            }
          }),
        { concurrency: 1, discard: true },
      );
    });
  return { collected, push, walk };
};

const constraintsForPackage = Effect.fn(function* constraintsForPackage(
  item: PublishedEntry,
  siblings: ReadonlyMap<string, PublishedEntry>,
) {
  if (!hasPublishedBin(item.manifest)) {
    return [item.entry.file, [] as readonly StandaloneConstraint[]] as const;
  }
  const files = yield* RepositoryFiles;
  const binDirectory = files.dirname(item.entry.file);
  const ownName = Option.getOrElse(
    Option.fromUndefinedOr(item.manifest.name),
    () => item.entry.name,
  );
  const walker = makePeerWalker(binDirectory, siblings, ownName);
  yield* Effect.forEach(
    topLevelEntriesOf(item.manifest),
    ([depName, rawRange]) =>
      Effect.gen(function* inspectTopLevel() {
        const resolved = yield* resolveInstalled(
          depName,
          [files.join(binDirectory, NODE_MODULES_DIRECTORY, depName)],
          siblings,
        );
        const normalized = publishedRange(ownName, depName)(rawRange, resolved);
        if (Option.isSome(normalized)) {
          walker.push({
            requirer: ownName,
            listed: depName,
            target: depName,
            range: normalized.value,
          });
        }
        if (Option.isSome(resolved)) {
          yield* walker.walk({
            currentName: depName,
            listed: depName,
            installed: resolved.value,
          });
        }
      }),
    { concurrency: 1, discard: true },
  );
  return [item.entry.file, walker.collected] as const;
});

/** @internal */
export const standaloneConstraintsOf = Effect.fn(function* standaloneConstraintsOf(
  found: readonly PublishedEntry[],
) {
  const siblings = siblingsMapOf(found);
  const entries = yield* Effect.forEach(found, (item) => constraintsForPackage(item, siblings), {
    concurrency: READ_CONCURRENCY,
  });
  return new Map(entries);
});

const focusOf = (ownName: string, conflict: StandaloneConflict): string => {
  if (conflict.left.requirer === ownName) {
    return conflict.right.listed;
  }
  return conflict.left.listed;
};

const conflictOffset = (
  found: PublishedFile,
  ownName: string,
  conflict: StandaloneConflict,
): number => {
  const focus = focusOf(ownName, conflict);
  if (
    Option.exists(Option.fromUndefinedOr(found.manifest.dependencies), (deps) =>
      Rec.has(deps, focus),
    )
  ) {
    return entryOffsetIn(found.source, Option.some(DEPENDENCY_SECTION.dependencies))(focus);
  }
  if (
    Option.exists(Option.fromUndefinedOr(found.manifest.peerDependencies), (peers) =>
      Rec.has(peers, focus),
    )
  ) {
    return entryOffsetIn(found.source, Option.some(DEPENDENCY_SECTION.peerDependencies))(focus);
  }
  return quotedNameIndex(found.source)(focus);
};

const messageFor = ({ target, left, right }: StandaloneConflict): string =>
  `cannot resolve "${target}" in a standalone npm install of this bin package: "${left.requirer}" requires ${target}@${left.range} while "${right.requirer}" requires ${target}@${right.range}. Align their peer ranges so \`npm install\` and \`npx\` resolve without ERESOLVE.`;

/** @internal */
export const binStandaloneInstallProblems =
  (constraintsByFile: ReadonlyMap<string, readonly StandaloneConstraint[]>) =>
  (found: PublishedFile): readonly Problem[] => {
    if (!hasPublishedBin(found.manifest)) {
      return [];
    }
    const ownName = Option.getOrElse(
      Option.fromUndefinedOr(found.manifest.name),
      () => found.entry.name,
    );
    const constraints = Option.getOrElse(
      Option.fromUndefinedOr(constraintsByFile.get(found.entry.file)),
      (): readonly StandaloneConstraint[] => [],
    );
    return pipe(
      standaloneConflictsOf(constraints),
      Arr.map((conflict) =>
        problemAtIndex(RULE)(found.entry.file, found.source)(
          conflictOffset(found, ownName, conflict),
          messageFor(conflict),
        ),
      ),
    );
  };
