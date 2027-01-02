import { Effect } from "effect";

import { checkedOutCommit } from "#/publish-workspace/checked-out-commit.ts";
import { listedIn } from "#/publish-workspace/graph.ts";
import type { Listed, Tasks } from "#/publish-workspace/graph.ts";
import { isVersioned } from "#/publish-workspace/manifest.ts";

import { NO_WORK } from "./due.ts";
import { passedVerify } from "./passed-verify.ts";
import { workNow } from "./ready.ts";

const verifiedWork = Effect.fn(function* verifiedWork(graph: Tasks, own: Listed) {
  const commit = yield* checkedOutCommit;
  const passed = yield* passedVerify(commit);
  if (!passed) {
    yield* Effect.logWarning(
      `not publishing ${own.directory}: the job verify has not passed on ${commit}`,
    );
    return NO_WORK;
  }
  const workspaces = yield* listedIn(graph);
  return yield* workNow(own, workspaces);
});

/** @internal */
export const workOf = Effect.fn(function* workOf(graph: Tasks, own: Listed) {
  if (!isVersioned(own.manifest)) {
    return NO_WORK;
  }
  return yield* verifiedWork(graph, own);
});
