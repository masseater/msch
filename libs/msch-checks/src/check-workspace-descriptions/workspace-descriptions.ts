import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.workspace-descriptions.rule */
const RULE: RuleName = "workspace-description";

/** @hime5 msch.workspace-descriptions.file-start */
const FILE_START = 1;

/** @internal */
export const checkWorkspaceDescriptions = Effect.fn(function* checkWorkspaceDescriptions(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const projects = yield* workspaceProjects(root);
  return pipe(
    projects,
    Arr.filter(({ description }) => Option.isNone(description)),
    Arr.map(({ directory }): Problem => ({
      file: files.join(root, directory, PACKAGE_JSON_FILE),
      line: FILE_START,
      column: FILE_START,
      rule: RULE,
      message:
        'Add a one-line "description" that says what this workspace is for. Agents find existing tools by these descriptions, so a workspace without one is invisible to them.',
    })),
  );
});
