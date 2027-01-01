import { deployEntries, siteEntries } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect } from "effect";

import { checkAllowedSrcFiles } from "./allowed-src-files.ts";
import { checkNoCopiedOracleModel } from "./no-copied-oracle-model.ts";
import { checkNoTestOnlyInternalModules } from "./no-test-only-internal-modules.ts";
import { oracleWorkspaces } from "./oracle-workspaces.ts";
import type { OracleWorkspace } from "./oracle-workspaces.ts";
import { checkVerifiedBoundaryCorpus } from "./verified-boundary-corpus.ts";

/** @hime5 msch.check-oracles.workspace-concurrency */
const WORKSPACE_CONCURRENCY = 8;

const checkWorkspace = Effect.fn(function* checkOracleWorkspace(
  root: string,
  workspace: OracleWorkspace,
  started: readonly string[],
) {
  const found = yield* Effect.all(
    [
      checkAllowedSrcFiles(root, workspace),
      checkNoTestOnlyInternalModules({ root, workspace, started }),
      checkVerifiedBoundaryCorpus(root, workspace),
      checkNoCopiedOracleModel(root, workspace),
    ],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});

const startedFiles = Effect.fn(function* startedFiles(root: string) {
  const found = yield* Effect.all([deployEntries(root), siteEntries(root)], {
    concurrency: "unbounded",
  });
  return Arr.flatten(found);
});

/** @internal */
export const checkOracles = Effect.fn(function* checkOracles(root: string) {
  const workspaces = yield* oracleWorkspaces(root);
  if (!Arr.isReadonlyArrayNonEmpty(workspaces)) {
    return [];
  }
  const started = yield* startedFiles(root);
  const found = yield* Effect.forEach(
    workspaces,
    (workspace) => checkWorkspace(root, workspace, started),
    { concurrency: WORKSPACE_CONCURRENCY },
  );
  return Arr.flatten(found);
});
