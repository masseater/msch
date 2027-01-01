import { Array as Arr, Effect } from "effect";

import { checkCommandEntries } from "./command-entries.ts";
import { checkConfigPaths } from "./config-paths.ts";
import { checkCrates } from "./crates.ts";
import { checkDeployEntryPatterns } from "./deploy-entry-patterns.ts";
import { checkFallowEntries } from "./fallow-entries.ts";
import { checkInheritedCompilerOptions } from "./inherited-compiler-options.ts";
import { checkRootWorkspacePaths } from "./root-workspace-paths.ts";
import { checkTasks } from "./task-checks.ts";
import { checkWorkspaceGroups } from "./workspace-groups.ts";

/** @internal */
export const checkWorkspaces = Effect.fn(function* checkWorkspaces(root: string) {
  const found = yield* Effect.all(
    [
      checkCommandEntries(root),
      checkConfigPaths(root),
      checkCrates(root),
      checkDeployEntryPatterns(root),
      checkFallowEntries(root),
      checkInheritedCompilerOptions(root),
      checkRootWorkspacePaths(root),
      checkTasks(root),
      checkWorkspaceGroups(root),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return Arr.flatten(found);
});
