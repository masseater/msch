import { outputOf, succeeds, writeOutputs } from "@r_masseater/node-repo/github-workflow";
import { readPackageJson, readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { compatCasesOf } from "./compat-manifest.ts";
import { goesToNpm } from "./manifest.ts";
import { graphTasks, workspacesOf } from "./plan.ts";

/**
 * JSON list of workspace directories, written as a workflow output for the compatibility matrix.
 */
const Directories = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/**
 * Tells whether a workspace goes to npm and declares Node.js ranges to test compatibility against.
 * @internal
 */
export const isChecked = Effect.fn("compat.isChecked")(function* isChecked(directory: string) {
  const plain = yield* readPackageJson(directory);
  if (!goesToNpm(plain)) {
    return false;
  }
  const manifest = yield* readVersionedPackageJson(directory);
  return !Arr.isReadonlyArrayEmpty(compatCasesOf(manifest));
});

/**
 * Matches a root file that every workspace's build reads, so changing it changes every workspace.
 * @hime5 msch.compat-plan.root-input
 */
const ROOT_INPUT =
  /^(?:package\.json|pnpm-workspace\.yaml|pnpm-lock\.yaml|\.npmrc|[^/]+\.config\.[cm]?[jt]s|tsconfig(?:\.[^/]+)?\.json)$/u;

/**
 * Separator between a workspace directory and the paths inside it.
 * @hime5 msch.compat-plan.separator
 */
const SEPARATOR = "/";

/**
 * A workspace together with the directories its build reads: itself and the workspaces it depends on.
 * @internal
 */
export interface Reach {
  readonly workspace: string;
  readonly closure: readonly string[];
}

/** Tells whether any of the changed paths lies inside a directory. */
const holdsAny =
  (paths: readonly string[]) =>
  (directory: string): boolean =>
    pipe(paths, Arr.some(Str.startsWith(`${directory}${SEPARATOR}`)));

/** Directory of the workspace a reach belongs to. */
const workspaceOf = ({ workspace }: Reach): string => workspace;

/**
 * Workspaces whose reach holds a changed path, or every workspace when a root input changed.
 * @internal
 */
export const touchedBy = (
  reaches: readonly Reach[],
  paths: readonly string[],
): readonly string[] => {
  if (
    pipe(
      paths,
      Arr.some((path) => ROOT_INPUT.test(path)),
    )
  ) {
    return pipe(reaches, Arr.map(workspaceOf));
  }
  return pipe(
    reaches,
    Arr.filter(({ closure }) => pipe(closure, Arr.some(holdsAny(paths)))),
    Arr.map(workspaceOf),
  );
};

/** Fetches a commit from origin when the shallow checkout does not hold it. */
const fetchCommit = Effect.fn("compat.fetchCommit")(function* fetchCommit(commit: string) {
  const present = yield* succeeds({
    command: "git",
    args: ["cat-file", "-e", `${commit}^{commit}`],
  });
  if (!present) {
    yield* succeeds({ command: "git", args: ["fetch", "--depth=1", "origin", commit] });
  }
});

/** Paths that changed between a commit and HEAD. */
const changedPaths = Effect.fn("compat.changedPaths")(function* changedPaths(since: string) {
  yield* fetchCommit(since);
  const output = yield* outputOf({ command: "git", args: ["diff", "--name-only", since, "HEAD"] });
  return pipe(Str.split(output, "\n"), Arr.filter(Str.isNonEmpty));
});

/** Paths that changed since a commit, or none when the commit cannot be read. */
const changedSince = (
  since: string,
): Effect.Effect<
  Option.Option<readonly string[]>,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> => changedPaths(since).pipe(Effect.option);

/** Directories a workspace's build reads, relative to the repository root. */
const reachOf = Effect.fn("compat.reachOf")(function* reachOf(workspace: string) {
  const files = yield* RepositoryFiles;
  const root = files.resolve(".");
  const directories = yield* workspaceClosure(files.join(root, workspace));
  const closure = pipe(
    directories,
    Arr.map((directory) => files.relative(root, directory)),
  );
  return { workspace, closure } satisfies Reach;
});

/** Workspaces that a change since a commit reaches, or all of them when the change is unknown. */
const touchedSince = Effect.fn("compat.touchedSince")(function* touchedSince(
  workspaces: readonly string[],
  since: string,
) {
  const paths = yield* changedSince(since);
  if (Option.isNone(paths)) {
    return workspaces;
  }
  const reaches = yield* Effect.forEach(workspaces, reachOf, { concurrency: 1 });
  return touchedBy(reaches, paths.value);
});

/**
 * Lists the workspaces whose compatibility is checked, only those a push changed when a base commit is given, and writes them as a workflow output.
 * @internal
 */
export const writeCompatPlan = Effect.fn("publish.compatPlan")(function* writeCompatPlan(
  since: Option.Option<string>,
) {
  const graph = yield* graphTasks;
  const listed = yield* Effect.filter(workspacesOf(graph), isChecked, { concurrency: 1 });
  const checked = yield* Option.match(since, {
    onNone: () => Effect.succeed(listed),
    onSome: (commit) => touchedSince(listed, commit),
  });
  const encoded = yield* Schema.encodeEffect(Directories)(checked);
  yield* Effect.logInfo(encoded);
  yield* writeOutputs({ directories: encoded });
});
