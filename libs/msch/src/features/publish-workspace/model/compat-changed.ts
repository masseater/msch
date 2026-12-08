import { Array as Arr, Config, Console, Effect, Semaphore, pipe } from "effect";
import { dual } from "effect/Function";

import { isChecked } from "./compat-plan.ts";
import { checkCompatPacking } from "./compat.ts";
import { graphTasks, workspacesOf } from "./plan.ts";

/** @hime5 msch.compat-changed.local-only Reason printed when the compat check is skipped in CI, where the compat jobs cover the packages a push changed. */
const LOCAL_ONLY = "the compat jobs of the verify workflow run it for the packages a push changed";

/** @hime5 msch.compat-changed.arity Argument count at which the workspace selection is applied directly instead of curried. */
const ARITY = 2;

/** @hime5 msch.compat-changed.single Permit count letting only one package be packed at a time. */
const SINGLE = 1;

const selected = (
  workspaces: readonly string[],
  directories: readonly string[],
): readonly string[] => {
  if (Arr.isReadonlyArrayEmpty(directories)) {
    return workspaces;
  }
  return pipe(
    workspaces,
    Arr.filter((workspace) => Arr.contains(directories, workspace)),
  );
};

/** @internal */
export const selectedWorkspaces: {
  (directories: readonly string[]): (workspaces: readonly string[]) => readonly string[];
  (workspaces: readonly string[], directories: readonly string[]): readonly string[];
} = dual(ARITY, selected);

/** @internal */
export const checkChangedCompat = Effect.fn("publish.compatChanged")(function* checkChangedCompat(
  directories: readonly string[],
) {
  const inCi = yield* Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));
  if (inCi) {
    return yield* Console.log(`compat skipped: ${LOCAL_ONLY}`);
  }
  const graph = yield* graphTasks;
  const chosen = selectedWorkspaces(workspacesOf(graph), directories);
  const checked = yield* Effect.filter(chosen, isChecked, { concurrency: 1 });
  const packing = yield* Semaphore.make(SINGLE);
  return yield* Effect.forEach(checked, (directory) => checkCompatPacking(directory, packing), {
    concurrency: "unbounded",
    discard: true,
  });
});
