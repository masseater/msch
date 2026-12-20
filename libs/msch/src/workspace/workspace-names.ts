import { unscopedNameOf } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { workspaceProjects } from "./workspace-projects.ts";
import type { WorkspaceProject } from "./workspace-projects.ts";

/** @hime5 msch.workspace-names.alternative */
const ALTERNATIVE = "|";

/** @hime5 msch.workspace-names.named-workspace */
export interface NamedWorkspace {
  readonly directory: string;
  readonly names: readonly string[];
  readonly packageName: Option.Option<string>;
  readonly published: boolean;
}

/** @internal */
export const patternOf = (names: readonly string[]): RegExp => {
  const alternatives = pipe(
    names,
    Arr.map((name) => RegExp.escape(name)),
  );
  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])(?:${Arr.join(alternatives, ALTERNATIVE)})(?![\\p{L}\\p{N}_-])`,
    "gu",
  );
};

const namedIn =
  (basename: (directory: string) => string) =>
  ({ directory, packageName, published }: WorkspaceProject): NamedWorkspace => {
    const unscoped = pipe(packageName, Option.map(unscopedNameOf));
    const names = pipe(
      [Option.some(directory), Option.some(basename(directory)), packageName, unscoped],
      Arr.getSomes,
      Arr.dedupe,
    );
    return { directory, names, packageName, published };
  };

/** @internal */
export const namedWorkspaces = Effect.fn(function* namedWorkspaces(root: string) {
  const files = yield* RepositoryFiles;
  const projects = yield* workspaceProjects(root);
  return pipe(projects, Arr.map(namedIn((directory) => files.basename(directory))));
});
