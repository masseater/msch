import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

import { workspaceDirectories } from "#/shared/workspace/index.ts";

/** @hime5 msch.member-sources.root-workspace Directory of the repository root workspace, left out of the member list. */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.member-sources.first First line and column, where file-wide problems are reported. */
const FIRST = 1;

export const memberWorkspaces = Effect.fn("memberWorkspaces")(function* memberWorkspaces(
  root: string,
) {
  const declared = yield* workspaceDirectories(root);
  return pipe(
    declared,
    Arr.filter((workspace) => workspace !== ROOT_WORKSPACE),
  );
});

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
