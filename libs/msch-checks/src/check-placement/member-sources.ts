import { workspaceDirectories } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.member-sources.root-workspace */
const ROOT_WORKSPACE = ".";

/** @hime5 msch.member-sources.file-start */
const FILE_START = 1;

export const memberWorkspaces = Effect.fn(function* memberWorkspaces(root: string) {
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
  line: FILE_START,
  column: FILE_START,
  rule,
  message,
});
