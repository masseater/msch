import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Config, Effect } from "effect";

import { ZIZMOR_ONLINE } from "#/guard-workflows/index.ts";

/** @hime5 msch.derived-workflows.workflow-files */
const WORKFLOW_FILES = [
  ":(glob).github/workflows/*.yml",
  ":(glob).github/workflows/*.yaml",
  ":(glob)**/action.yml",
  ":(glob)**/action.yaml",
];

/** @internal */
export const derivedWorkflows = Effect.fn(function* derivedWorkflows(root: string) {
  const files = yield* RepositoryFiles;
  const tracked = yield* files.trackedFiles(root, WORKFLOW_FILES);
  const zizmorOnline = yield* Config.Boolean(ZIZMOR_ONLINE).pipe(Config.withDefault(false));
  return { workflows: Arr.isReadonlyArrayNonEmpty(tracked), zizmorOnline };
});
