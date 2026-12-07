import { Array as Arr, Effect, pipe } from "effect";

import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { workspaceDirectories } from "#/shared/workspace/index.ts";

const ROOT_WORKSPACE = ".";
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
