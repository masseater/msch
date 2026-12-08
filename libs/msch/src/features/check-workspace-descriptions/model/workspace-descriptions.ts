import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { workspaceProjects } from "#/shared/workspace/index.ts";

/** @hime5 msch.workspace-descriptions.rule Rule name under which a workspace without a description is reported. */
const RULE: RuleName = "workspace-description";

/** @hime5 msch.workspace-descriptions.first-line Line that a manifest-wide finding points at. */
const FIRST = 1;

/** @internal */
export const checkWorkspaceDescriptions = Effect.fn("checkWorkspaceDescriptions")(
  function* checkWorkspaceDescriptions(root: string) {
    const files = yield* RepositoryFiles;
    const projects = yield* workspaceProjects(root);
    return pipe(
      projects,
      Arr.filter(({ description }) => Option.isNone(description)),
      Arr.map(({ directory }): Problem => ({
        file: files.join(root, directory, PACKAGE_JSON_FILE),
        line: FIRST,
        column: FIRST,
        rule: RULE,
        message:
          'Add a one-line "description" that says what this workspace is for. Agents find existing tools by these descriptions, so a workspace without one is invisible to them.',
      })),
    );
  },
);
