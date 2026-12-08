import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { isBinEntry, packedWorkspaces, publicEntriesOf } from "#/package/index.ts";
import type { PackedWorkspace, PublicEntry } from "#/package/index.ts";

import type { BundleFailed, BundleScope } from "./consumer-bundle.ts";
import { bundleScopeOf, declaredBy, locatedManifest } from "./manifest.ts";
import type { Declared, LocatedManifest } from "./manifest.ts";
import { optionalPeerProblems, requiredPeerProblems } from "./optional-peers.ts";
import type { Located } from "./optional-peers.ts";
import { excessOf, sideEffectProblems } from "./side-effects.ts";
import { bundledSideEffectProblems, topLevelEffects } from "./top-level-effects.ts";
import { modulesToScan, usedBy } from "./usage.ts";
import type { Used } from "./usage.ts";

/** @hime5 msch.tree-shaking.bundle-rule */
const BUNDLE: RuleName = "tree-shake-bundle";

/** @hime5 msch.tree-shaking.bundle-concurrency */
const BUNDLE_CONCURRENCY = 4;

/** @hime5 msch.tree-shaking.package */
interface Package {
  readonly root: string;
  readonly workspace: PackedWorkspace;
  readonly located: Located;
  readonly manifest: LocatedManifest["manifest"];
}

/** @hime5 msch.tree-shaking.shape */
interface Shape {
  readonly scope: BundleScope;
  readonly declared: Declared;
  readonly entries: readonly PublicEntry[];
}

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

const bundleProblem = (file: string, error: BundleFailed): readonly Problem[] => [
  problemInFile(BUNDLE)(file, `does not bundle for the tree-shaking check. ${error.detail}`),
];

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

/** @internal */
export const checkTreeShaking = Effect.fn("checkTreeShaking")(function* checkTreeShaking(
  root: string,
  directories: readonly string[] = [],
) {
  const files = yield* RepositoryFiles;
  const workspaces = yield* packedWorkspaces(root);
  const chosen = pipe(
    workspaces,
    Arr.filter(
      (workspace) =>
        Arr.isReadonlyArrayEmpty(directories) ||
        Arr.contains(directories, files.relative(root, workspace.directory)),
    ),
  );
  const found = yield* Effect.forEach(chosen, (workspace) => workspaceProblems(root, workspace), {
    concurrency: 1,
  });
  return Arr.flatten(found);
});
