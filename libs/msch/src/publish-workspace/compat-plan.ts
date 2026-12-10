import { outputOf, succeeds, writeOutputs } from "@r_masseater/node-repo/github-workflow";
import { readPackageJson, readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { workspaceClosure } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { extname } from "pathe";

import { compatCasesOf } from "./compat-manifest.ts";
import { goesToNpm } from "./manifest.ts";
import { graphTasks, workspacesOf } from "./plan.ts";

/** @hime5 msch.compat-plan.directories */
const Directories = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/** @internal */
export const isChecked = Effect.fn("compat.isChecked")(function* isChecked(directory: string) {
  const plain = yield* readPackageJson(directory);
  if (!goesToNpm(plain)) {
    return false;
  }
  const manifest = yield* readVersionedPackageJson(directory);
  return !Arr.isReadonlyArrayEmpty(compatCasesOf(manifest));
});

/** @hime5 msch.compat-plan.root-input */
const ROOT_FILES = new Set(["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", ".npmrc"]);

/** @hime5 msch.compat-plan.config-extensions */
const CONFIG_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"]);

/** @hime5 msch.compat-plan.separator */
const SEPARATOR = "/";

/** @hime5 msch.compat-plan.start */
const START = 0;

const isRootConfigFile = (path: string): boolean => {
  const extension = extname(path);
  if (!CONFIG_EXTENSIONS.has(extension)) {
    return false;
  }
  const stem = Str.slice(START, path.length - extension.length)(path);
  return Str.endsWith(".config")(stem) && stem.length > ".config".length;
};

const isRootInput = (path: string): boolean => {
  if (Str.includes(SEPARATOR)(path)) {
    return false;
  }
  if (ROOT_FILES.has(path) || path === "tsconfig.json") {
    return true;
  }
  if (Str.startsWith("tsconfig.")(path) && Str.endsWith(".json")(path)) {
    return true;
  }
  return isRootConfigFile(path);
};

/**
 * @hime5 msch.compat-plan.reach
 * @internal
 */
export interface Reach {
  readonly workspace: string;
  readonly closure: readonly string[];
}

const holdsAny =
  (paths: readonly string[]) =>
  (directory: string): boolean =>
    pipe(paths, Arr.some(Str.startsWith(`${directory}${SEPARATOR}`)));

const workspaceOf = ({ workspace }: Reach): string => workspace;

/** @internal */
export const touchedBy = (
  reaches: readonly Reach[],
  paths: readonly string[],
): readonly string[] => {
  if (pipe(paths, Arr.some(isRootInput))) {
    return pipe(reaches, Arr.map(workspaceOf));
  }
  return pipe(
    reaches,
    Arr.filter(({ closure }) => pipe(closure, Arr.some(holdsAny(paths)))),
    Arr.map(workspaceOf),
  );
};

const fetchCommit = Effect.fn("compat.fetchCommit")(function* fetchCommit(commit: string) {
  const present = yield* succeeds({
    command: "git",
    args: ["cat-file", "-e", `${commit}^{commit}`],
  });
  if (!present) {
    yield* succeeds({ command: "git", args: ["fetch", "--depth=1", "origin", commit] });
  }
});

const changedPaths = Effect.fn("compat.changedPaths")(function* changedPaths(since: string) {
  yield* fetchCommit(since);
  const output = yield* outputOf({ command: "git", args: ["diff", "--name-only", since, "HEAD"] });
  return pipe(Str.split(output, "\n"), Arr.filter(Str.isNonEmpty));
});

const changedSince = (
  since: string,
): Effect.Effect<
  Option.Option<readonly string[]>,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> => changedPaths(since).pipe(Effect.option);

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

/** @internal */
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
