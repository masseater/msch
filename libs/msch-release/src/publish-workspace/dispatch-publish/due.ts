import { Array as Arr, Effect, Option, pipe } from "effect";

import { buildsOf } from "#/publish-workspace/build-natives/index.ts";
import { lacksRelease } from "#/publish-workspace/github-releases.ts";
import type { Listed } from "#/publish-workspace/graph.ts";
import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";
import { goesToNpm, isRoot, isVersioned, tagOf } from "#/publish-workspace/manifest.ts";
import { onNpm } from "#/publish-workspace/read-registry/index.ts";
import { originOf } from "#/publish-workspace/tags.ts";
import type { Origin, Tags } from "#/publish-workspace/tags.ts";

import { tasksAddedSince } from "./added-tasks.ts";
import type { Step } from "./order.ts";
import { workspaceDependencies } from "./workspace-dependencies.ts";

/** @hime5 msch.due.lookup-concurrency */
const LOOKUP_CONCURRENCY = 16;

/**
 * @hime5 msch.publish.due-packages
 * @internal
 */
export interface Due {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly npm: boolean;
}

/**
 * @hime5 msch.due.work
 * @internal
 */
export interface Work extends Origin {
  readonly npm: boolean;
  readonly release: boolean;
  readonly added: readonly string[];
}

/**
 * @hime5 msch.due.no-work
 * @internal
 */
export const NO_WORK: Work = {
  npm: false,
  release: false,
  untagged: false,
  commit: Option.none(),
  added: [],
};

/** @hime5 msch.due.no-assets */
const NO_ASSETS: Pick<Work, "release" | "added"> = { release: false, added: [] };

const assetsOf = Effect.fn(function* assetsOf(
  { directory, manifest, tasks }: Listed,
  commit: string,
) {
  const tag = tagOf({ directory, ...manifest });
  if (!(yield* lacksRelease(directory, tag, buildsOf(tasks)))) {
    return NO_ASSETS;
  }
  const added = yield* tasksAddedSince(commit, directory);
  const builds = buildsOf(Arr.difference(tasks, added));
  return { release: isRoot(directory) || Arr.isReadonlyArrayNonEmpty(builds), added };
});

const workOf = Effect.fn(function* workOf(tags: Tags, listed: Listed) {
  const { directory, manifest } = listed;
  if (!isVersioned(manifest)) {
    return NO_WORK;
  }
  const npm = goesToNpm(manifest) && !(yield* onNpm(manifest));
  const { untagged, commit } = yield* originOf(tags, { directory, manifest }, npm);
  const assets = yield* pipe(
    commit,
    Option.map((sha) => assetsOf(listed, sha)),
    Effect.transposeOption,
    Effect.map(Option.getOrElse(() => NO_ASSETS)),
  );
  return { npm, untagged, commit, ...assets } satisfies Work;
});

const lookedAt = Effect.fn(function* lookedAt(tags: Tags, listed: Listed) {
  const work = yield* workOf(tags, listed);
  return { ...listed, ...work };
});

/** @internal */
export const dueAmong = Effect.fn(function* dueAmong(tags: Tags, workspaces: readonly Listed[]) {
  const looked = yield* Effect.forEach(workspaces, (listed) => lookedAt(tags, listed), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return pipe(
    looked,
    Arr.filter(({ npm, release, untagged }) => npm || release || untagged),
  );
});

/** @internal */
export const stepsOf = (due: readonly Due[]): readonly Step[] =>
  pipe(
    due,
    Arr.map(({ directory, manifest }): Step => {
      const wanted = workspaceDependencies(manifest);
      return {
        directory,
        needs: pipe(
          due,
          Arr.filter((other) => other.npm && Arr.contains(wanted, other.manifest.name)),
          Arr.map((other) => other.directory),
        ),
      };
    }),
  );

const publishingOf = (due: readonly Due[]): readonly Due[] =>
  pipe(
    due,
    Arr.filter(({ npm }) => npm),
  );

const namesOf = ({ manifest }: Due): readonly string[] => [
  manifest.name,
  ...workspaceDependencies(manifest),
];

const usesAny =
  (names: readonly string[]) =>
  (one: Due): boolean =>
    pipe(
      namesOf(one),
      Arr.some((name) => Arr.contains(names, name)),
    );

const spread = (steps: readonly Step[], held: readonly string[]): readonly string[] => {
  const more = pipe(
    steps,
    Arr.filter(
      ({ directory, needs }) =>
        !Arr.contains(held, directory) &&
        pipe(
          needs,
          Arr.some((need) => Arr.contains(held, need)),
        ),
    ),
    Arr.map(({ directory }) => directory),
  );
  if (Arr.isReadonlyArrayEmpty(more)) {
    return held;
  }
  return spread(steps, [...held, ...more]);
};

/** @internal */
export const heldBack = (due: readonly Due[], changed: readonly string[]): readonly string[] => {
  const publishing = publishingOf(due);
  const outgrown = pipe(
    publishing,
    Arr.filter(usesAny(changed)),
    Arr.map(({ directory }) => directory),
  );
  return spread(stepsOf(publishing), outgrown);
};

/** @internal */
export const publishedNames = (due: readonly Due[]): readonly string[] =>
  pipe(publishingOf(due), Arr.flatMap(namesOf), Arr.dedupe);
