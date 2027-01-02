import { Array as Arr, Effect } from "effect";

import { checkTasks } from "./check-tasks/index.ts";
import { checkCommandEntries } from "./command-entries.ts";
import { checkConfigPaths } from "./config-paths.ts";
import { checkCrates } from "./crates.ts";
import { checkDeployEntryPatterns } from "./deploy-entry-patterns.ts";
import { checkRootWorkspacePaths } from "./root-workspace-paths.ts";
import { checkTsconfigs } from "./tsconfig-checks.ts";
import { checkWorkspaceGroups } from "./workspace-groups.ts";
import { checkWorkspaceNames } from "./workspace-names.ts";

/** @internal */
export const checkWorkspaces = Effect.fn(function* checkWorkspaces(root: string) {
  const found = yield* Effect.all(
    [
      checkCommandEntries(root),
      checkConfigPaths(root),
      checkCrates(root),
      checkDeployEntryPatterns(root),
      checkRootWorkspacePaths(root),
      checkTasks(root),
      checkTsconfigs(root),
      checkWorkspaceGroups(root),
      checkWorkspaceNames(root),
    ],
    {
      concurrency: "unbounded",
    },
  );
  return Arr.flatten(found);
});
