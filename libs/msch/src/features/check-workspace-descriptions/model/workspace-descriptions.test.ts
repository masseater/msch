import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkWorkspaceDescriptions } from "./workspace-descriptions.ts";

/**
 * Case where workspaces with a missing or empty description are reported and the described one
 * passes.
 * @hime5 msch.workspace-descriptions.test.flags-missing
 */
const flagsWorkspacesWithoutDescriptions = Effect.gen(
  function* flagsWorkspacesWithoutDescriptions() {
    const files = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith({
      "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
      "package.json": '{ "name": "root", "private": true }\n',
      "libs/described/package.json": '{ "name": "described", "description": "Does one thing." }\n',
      "libs/missing/package.json": '{ "name": "missing" }\n',
      "libs/blank/package.json": '{ "name": "blank", "description": "" }\n',
    });
    const problems = yield* checkWorkspaceDescriptions(root);

    expect(
      pipe(
        problems,
        Arr.map(({ file, rule }) => `${files.relative(root, file)} ${rule}`),
        Arr.sortWith((line) => line, Str.Order),
      ),
    ).toStrictEqual([
      "libs/blank/package.json workspace-description",
      "libs/missing/package.json workspace-description",
    ]);
  },
);

layer(fixtureLayer)("every workspace says what it is for", (it) => {
  it.effect("flags workspaces without a description", () => flagsWorkspacesWithoutDescriptions);
});
