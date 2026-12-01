import { Array as Arr, Config, Console, Effect, pipe } from "effect";
import { dual } from "effect/Function";

import { isChecked } from "./compat-plan.ts";
import { checkCompat } from "./compat.ts";
import { checkConsumers } from "./consumers.ts";
import { graphTasks, workspacesOf } from "./plan.ts";

const LOCAL_ONLY = "the compat jobs of the verify workflow run it for every package in CI";

const ARITY = 2;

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
  yield* Effect.forEach(checked, checkCompat, { concurrency: 1, discard: true });
  return yield* checkConsumers(checked);
});
