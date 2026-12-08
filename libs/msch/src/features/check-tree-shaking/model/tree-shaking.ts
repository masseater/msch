import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { isBinEntry, packedWorkspaces, publicEntriesOf } from "#/shared/package/index.ts";
import type { PackedWorkspace, PublicEntry } from "#/shared/package/index.ts";

import type { BundleFailed, BundleScope } from "./consumer-bundle.ts";
import { bundleScopeOf, declaredBy, locatedManifest } from "./manifest.ts";
import type { Declared, LocatedManifest } from "./manifest.ts";
import { optionalPeerProblems, requiredPeerProblems } from "./optional-peers.ts";
import type { Located } from "./optional-peers.ts";
import { excessOf, sideEffectProblems } from "./side-effects.ts";
import { bundledSideEffectProblems, topLevelEffects } from "./top-level-effects.ts";
import { modulesToScan, usedBy } from "./usage.ts";
import type { Used } from "./usage.ts";

/**
 * Rule reporting a package that fails to bundle for the check.
 * @hime5 msch.tree-shaking.bundle-rule
 */
const BUNDLE: RuleName = "tree-shake-bundle";

/**
 * How many entries are bundled at once.
 * @hime5 msch.tree-shaking.bundle-concurrency
 */
const BUNDLE_CONCURRENCY = 4;

/** A published workspace with its manifest and where the manifest was read from. */
interface Package {
  readonly root: string;
  readonly workspace: PackedWorkspace;
  readonly located: Located;
  readonly manifest: LocatedManifest["manifest"];
}

/**
 * What bundling a package needs: its bundle scope, its declared side effects and its public
 * entries.
 */
interface Shape {
  readonly scope: BundleScope;
  readonly declared: Declared;
  readonly entries: readonly PublicEntry[];
}

/** Works out the bundle scope, side effect declaration and distinct public entries of a package. */
const shapeOf = Effect.fn("shapeOf")(function* shapeOf({ workspace, manifest }: Package) {
  const files = yield* RepositoryFiles;
  const join = (target: string): string => files.join(workspace.directory, target);
  const entries = pipe(
    publicEntriesOf({ manifest, join, packEntries: workspace.packEntries }),
    Arr.dedupeWith(
      (left, right) => left.source === right.source && isBinEntry(left) === isBinEntry(right),
    ),
  );
  return {
    scope: bundleScopeOf({ manifest, workspace }),
    declared: declaredBy({ declared: manifest.sideEffects, locator: { workspace, join } }),
    entries,
  } satisfies Shape;
});

/** Finds code an entry keeps after tree shaking although no side effects are declared for it. */
const excessesOf = Effect.fn("excessesOf")(function* excessesOf({
  scope,
  declared,
  entries,
}: Shape) {
  if (declared.complete) {
    return [];
  }
  const shaken = pipe(
    entries,
    Arr.filter((entry) => !isBinEntry(entry) && !declared.entries.has(entry.source)),
  );
  const found = yield* Effect.forEach(
    shaken,
    (entry) => excessOf({ scope, effectful: declared.effectful, entry }),
    { concurrency: BUNDLE_CONCURRENCY },
  );
  return Arr.flatten(found);
});

/** Finds top-level effects in modules a package claims to be free of side effects. */
const effectsOf = Effect.fn("effectsOf")(function* effectsOf(
  root: string,
  declared: Declared,
  used: readonly Used[],
) {
  if (!declared.claimed) {
    return [];
  }
  return yield* topLevelEffects(root, modulesToScan({ used, declared }));
});

/**
 * Collects every tree-shaking finding of one package: excess code, top-level effects and peer
 * dependency mistakes.
 */
const analyse = Effect.fn("analyse")(function* analyse(pack: Package) {
  const { root, workspace, located, manifest } = pack;
  const shape = yield* shapeOf(pack);
  const excesses = yield* excessesOf(shape);
  const used = yield* Effect.forEach(shape.entries, (entry) => usedBy(shape.scope, entry), {
    concurrency: BUNDLE_CONCURRENCY,
  });
  const effects = yield* effectsOf(root, shape.declared, used);
  const bundled = yield* bundledSideEffectProblems({
    root,
    directory: workspace.directory,
    located,
    used,
  });
  return [
    ...sideEffectProblems({ file: located.file, source: located.source, excesses }),
    ...effects,
    ...optionalPeerProblems({ located, manifest, used }),
    ...requiredPeerProblems({ located, manifest, used }),
    ...bundled,
  ];
});

/** Reports a package that could not be bundled, with the bundler's detail. */
const bundleProblem = (file: string, error: BundleFailed): readonly Problem[] => [
  problemInFile(BUNDLE)(file, `does not bundle for the tree-shaking check. ${error.detail}`),
];

/** Checks one published workspace, turning a bundling failure into a finding. */
const workspaceProblems = Effect.fn("workspaceProblems")(function* workspaceProblems(
  root: string,
  workspace: PackedWorkspace,
) {
  const found = yield* locatedManifest(workspace);
  if (Option.isNone(found)) {
    return [];
  }
  const { file, source, manifest } = found.value;
  return yield* analyse({ root, workspace, located: { file, source }, manifest }).pipe(
    Effect.catchTag("BundleFailed", (error) => Effect.succeed(bundleProblem(file, error))),
  );
});

/**
 * Checks that every published workspace tree-shakes and declares its side effects and peers
 * correctly.
 * @internal
 */
export const checkTreeShaking = Effect.fn("checkTreeShaking")(function* checkTreeShaking(
  root: string,
) {
  const workspaces = yield* packedWorkspaces(root);
  const found = yield* Effect.forEach(
    workspaces,
    (workspace) => workspaceProblems(root, workspace),
    { concurrency: 1 },
  );
  return Arr.flatten(found);
});
