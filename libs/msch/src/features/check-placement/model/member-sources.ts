import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/**
 * Directory of the repository root workspace, left out of the member list.
 * @hime5 msch.member-sources.root-workspace
 */
const ROOT_WORKSPACE = ".";

/**
 * First line and column, where file-wide problems are reported.
 * @hime5 msch.member-sources.first
 */
const FIRST = 1;

/** Workspace directories declared in the repository, apart from the root. */
export const memberWorkspaces = Effect.fn("memberWorkspaces")(function* memberWorkspaces(
  root: string,
) {
  const declared = yield* workspaceDirectories(root);
  return pipe(
    declared,
    Arr.filter((workspace) => workspace !== ROOT_WORKSPACE),
  );
});

/** Problem about a whole file, reported at its first line and column. */
export const fileProblem = ({
  file,
  rule,
  message,
}: Readonly<{ file: string; rule: RuleName; message: string }>): Problem => ({
  file,
  line: FIRST,
  column: FIRST,
  rule,
  message,
});
