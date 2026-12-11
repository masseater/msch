import { Array as Arr, Effect } from "effect";

import { checkAllowedSrcFiles } from "./allowed-src-files.ts";
import { checkNoCopiedOracleModel } from "./no-copied-oracle-model.ts";
import { checkNoTestOnlyInternalModules } from "./no-test-only-internal-modules.ts";
import { oracleWorkspaces } from "./oracle-workspaces.ts";
import type { OracleWorkspace } from "./oracle-workspaces.ts";
import { checkVerifiedBoundaryCorpus } from "./verified-boundary-corpus.ts";

/** @hime5 msch.check-oracles.workspace-concurrency */
const WORKSPACE_CONCURRENCY = 8;

const checkWorkspace = Effect.fn("checkOracleWorkspace")(function* checkOracleWorkspace(
  root: string,
  workspace: OracleWorkspace,
) {
  const found = yield* Effect.all(
    [
      checkAllowedSrcFiles(root, workspace),
      checkNoTestOnlyInternalModules(root, workspace),
      checkVerifiedBoundaryCorpus(root, workspace),
      checkNoCopiedOracleModel(root, workspace),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});

/** @internal */
export const checkOracles = Effect.fn("checkOracles")(function* checkOracles(root: string) {
  const workspaces = yield* oracleWorkspaces(root);
  const found = yield* Effect.forEach(workspaces, (workspace) => checkWorkspace(root, workspace), {
    concurrency: WORKSPACE_CONCURRENCY,
  });
  return Arr.flatten(found);
});
