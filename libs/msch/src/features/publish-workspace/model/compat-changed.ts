import { Array as Arr, Config, Console, Effect, Semaphore, pipe } from "effect";
import { dual } from "effect/Function";

import { isChecked } from "./compat-plan.ts";
import { checkCompatPacking } from "./compat.ts";
import { graphTasks, workspacesOf } from "./plan.ts";

/**
 * Reason printed when the compat check is skipped in CI, where the compat jobs cover the packages a push changed.
 * @hime5 msch.compat-changed.local-only
 */
const LOCAL_ONLY = "the compat jobs of the verify workflow run it for the packages a push changed";

/**
 * Argument count at which the workspace selection is applied directly instead of curried.
 * @hime5 msch.compat-changed.arity
 */
const ARITY = 2;

/**
 * Permit count letting only one package be packed at a time.
 * @hime5 msch.compat-changed.single
 */
const SINGLE = 1;

/** Keeps the workspaces named by the requested directories, or all of them when none are named. */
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

/**
 * Narrows the workspaces to check to the requested directories, usable in data-first or data-last
 * form.
 * @internal
 */
export const selectedWorkspaces: {
  (directories: readonly string[]): (workspaces: readonly string[]) => readonly string[];
  (workspaces: readonly string[], directories: readonly string[]): readonly string[];
} = dual(ARITY, selected);

/**
 * Runs the compatibility packing and consumer checks locally for the chosen workspaces, skipping in
 * CI.
 * @internal
 */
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
