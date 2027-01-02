import { Array as Arr, Effect, Option, pipe } from "effect";

import { changedDependencies } from "#/publish-workspace/changed-dependencies.ts";
import type { Listed } from "#/publish-workspace/graph.ts";
import { repositoryTags } from "#/publish-workspace/tags.ts";

import { dueAmong, heldBack, NO_WORK, publishedNames, stepsOf } from "./due.ts";
import type { Work } from "./due.ts";
import { wavesOf } from "./order.ts";
import { workspaceDependencies } from "./workspace-dependencies.ts";

/** @hime5 msch.ready.checked-out-ref */
const CHECKED_OUT = "HEAD";

/** @internal */
export const readyAmong = Effect.fn(function* readyAmong(
  ref: string,
  workspaces: readonly Listed[],
) {
  const tags = yield* repositoryTags();
  const due = yield* dueAmong(tags, workspaces);
  const changed = yield* changedDependencies(ref, publishedNames(due));
  const held = heldBack(due, changed);
  if (Arr.isReadonlyArrayNonEmpty(held)) {
    yield* Effect.logInfo(
      `not publishing ${Arr.join(held, ", ")}: the repository has changes of ${Arr.join(changed, ", ")} that no version has yet, or npm has a newer version. These wait until the release pull request that raises them is merged.`,
    );
  }
  return pipe(
    due,
    Arr.filter(({ directory }) => !Arr.contains(held, directory)),
  );
});

/** @internal */
export const workNow = Effect.fn(function* workNow(own: Listed, workspaces: readonly Listed[]) {
  const wanted = workspaceDependencies(own.manifest);
  const needed = pipe(
    workspaces,
    Arr.filter(({ manifest }) => Arr.contains(wanted, manifest.name)),
  );
  const ready = yield* readyAmong(CHECKED_OUT, [own, ...needed]);
  const waves = yield* wavesOf(stepsOf(ready));
  const isFirst = Option.exists(Arr.head(waves), (first) => Arr.contains(first, own.directory));
  return pipe(
    ready,
    Arr.findFirst(({ directory }) => isFirst && directory === own.directory),
    Option.getOrElse((): Work => NO_WORK),
  );
});
