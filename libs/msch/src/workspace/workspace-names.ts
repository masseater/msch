import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { workspaceProjects } from "./workspace-projects.ts";
import type { WorkspaceProject } from "./workspace-projects.ts";

/** @hime5 msch.workspace-names.alternative */
const ALTERNATIVE = "|";

/** @hime5 msch.workspace-names.min-slash-index */
const MIN_SLASH_INDEX = 1;

const unscopedOf = (name: string): string => {
  if (!Str.startsWith("@")(name)) {
    return name;
  }
  return pipe(
    Str.indexOf("/")(name),
    Option.filter((slash) => slash > MIN_SLASH_INDEX),
    Option.map((slash) => Str.slice(slash + "/".length)(name)),
    Option.getOrElse(() => name),
  );
};

/** @hime5 msch.workspace-names.special */
const SPECIAL = /[$()*+.?[\\\]^{|}]/gu;

/** @hime5 msch.workspace-names.named-workspace */
export interface NamedWorkspace {
  readonly directory: string;
  readonly names: readonly string[];
  readonly packageName: Option.Option<string>;
}

/** @internal */
export const patternOf = (names: readonly string[]): RegExp => {
  const alternatives = pipe(names, Arr.map(Str.replaceAll(SPECIAL, String.raw`\$&`)));
  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])(?:${Arr.join(alternatives, ALTERNATIVE)})(?![\\p{L}\\p{N}_-])`,
    "gu",
  );
};

const namedIn =
  (basename: (directory: string) => string) =>
  ({ directory, packageName }: WorkspaceProject): NamedWorkspace => {
    const unscoped = pipe(packageName, Option.map(unscopedOf));
    const names = pipe(
      [Option.some(directory), Option.some(basename(directory)), packageName, unscoped],
      Arr.getSomes,
      Arr.dedupe,
    );
    return { directory, names, packageName };
  };

/** @internal */
export const namedWorkspaces = Effect.fn("namedWorkspaces")(function* namedWorkspaces(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const projects = yield* workspaceProjects(root);
  return pipe(projects, Arr.map(namedIn((directory) => files.basename(directory))));
});
