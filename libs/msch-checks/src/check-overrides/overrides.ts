import {
  NODE_MODULES_DIRECTORY,
  PACKAGE_JSON_FILE,
  PNPM_WORKSPACE_FILE,
} from "@r_masseater/glossary";
import {
  NPMRC_FILE,
  PATCHES_DIRECTORY,
  PNPM_LOCK_FILE,
  SHELL_INTERPRETER,
} from "@r_masseater/msch-vocabulary";
import { run } from "@r_masseater/node-repo/process";
import { lockedGraph, updateWorkspaceManifest } from "@r_masseater/pnpm-files/pnpm";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { overrideProblem, unjudgedOverride } from "./override-findings.ts";
import type { LocatedOverride } from "./override-findings.ts";
import { unlessPassed } from "./override-records.ts";
import {
  BASELINE_PROBE,
  advisoriesIn,
  auditFailureIn,
  judge,
  overrideKeysOf,
  peerIssuesIn,
  resolutionFailureIn,
  resolutionOf,
  withBaselineProbe,
  withoutOverride,
  workspaceOverrides,
} from "./override-resolution.ts";
import type { Overrides } from "./override-resolution.ts";

type LockedNode = Option.Option.Value<Effect.Success<ReturnType<typeof lockedGraph>>>[number];

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.overrides.manifest-pathspec */
const MANIFEST_PATHSPEC = `*${PACKAGE_JSON_FILE}`;

/** @hime5 msch.overrides.resolution-files */
const RESOLUTION_FILES = [
  MANIFEST_PATHSPEC,
  PNPM_WORKSPACE_FILE,
  PNPM_LOCK_FILE,
  NPMRC_FILE,
  PATCHES_DIRECTORY,
];

/** @hime5 msch.overrides.list-files */
const LIST_FILES = [
  "ls-files",
  "-z",
  "--cached",
  "--others",
  "--exclude-standard",
  `--exclude=${NODE_MODULES_DIRECTORY}/`,
  "--",
  ...RESOLUTION_FILES,
];

/** @hime5 msch.overrides.resolve-command */
const RESOLVE_COMMAND =
  "vp install --lockfile-only --ignore-scripts -- --link-workspace-packages --reporter=ndjson 2>&1";

/** @hime5 msch.overrides.resolution-concurrency */
const RESOLUTION_CONCURRENCY = 2;

const taggedError = Schema.TaggedError;

class OverrideResolutionFailed extends taggedError<
  OverrideResolutionFailed,
  { readonly brand: unique symbol }
>()("OverrideResolutionFailed", { override: Schema.String, message: Schema.String }) {}

/** @hime5 msch.overrides.candidate-services */
type CandidateServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/** @hime5 msch.overrides.workspace */
interface Workspace {
  readonly root: string;
  readonly files: readonly string[];
  readonly overrides: Overrides;
}

const resolveIn = (
  directory: string,
  override: string,
): Effect.Effect<string, OverrideResolutionFailed, ChildProcessSpawner.ChildProcessSpawner> =>
  run(SHELL_INTERPRETER.sh, ["-c", RESOLVE_COMMAND], { cwd: directory, env: { CI: "true" } }).pipe(
    Effect.mapError(({ output }) =>
      OverrideResolutionFailed.make({
        override,
        message: `pnpm could not resolve the workspace: ${resolutionFailureIn(output)}`,
      }),
    ),
  );

const auditIn = Effect.fn(function* auditIn(directory: string, override: string) {
  const report = yield* run("vp", ["pm", "audit", "--json"], { cwd: directory }).pipe(
    Effect.catch(({ output }) => Effect.succeed(output)),
  );
  return yield* Effect.fromOption(advisoriesIn(report)).pipe(
    Effect.mapError(() =>
      OverrideResolutionFailed.make({
        override,
        message: `npm gave no audit: ${auditFailureIn(report)}`,
      }),
    ),
  );
});

const resolutionFiles = Effect.fn(function* resolutionFiles(root: string) {
  const listed = yield* run("git", LIST_FILES, { cwd: root });
  const names = pipe(Str.split(listed, "\0"), Arr.filter(Str.isNonEmpty));
  return Arr.sort(names, Order.String);
});

const copyFiles = Effect.fn(function* copyFiles(workspace: Workspace, directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const copyOne = (file: string): Effect.Effect<void, PlatformError.PlatformError> => {
    const source = path.join(workspace.root, file);
    const target = path.join(directory, file);
    const copy = fs.copyFile(source, target);
    const write = fs
      .makeDirectory(path.dirname(target), { recursive: true })
      .pipe(Effect.andThen(copy));
    return Effect.when(write, fs.exists(source));
  };
  yield* Effect.forEach(workspace.files, copyOne, { concurrency: 1, discard: true });
});

const lockedNodesIn = (
  directory: string,
  override: string,
): Effect.Effect<readonly LockedNode[], OverrideResolutionFailed> =>
  lockedGraph(directory).pipe(
    Effect.mapBoth({
      onSuccess: Option.getOrElse((): readonly LockedNode[] => []),
      onFailure: ({ reason }) => OverrideResolutionFailed.make({ override, message: reason }),
    }),
  );

const resolutionWith = Effect.fn(function* resolutionWith(
  workspace: Workspace,
  override: string,
  overrides: Overrides,
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-overrides-" });
  yield* copyFiles(workspace, directory);
  yield* updateWorkspaceManifest(directory, { overrides: { ...overrides } }).pipe(
    Effect.mapError(({ reason }) => OverrideResolutionFailed.make({ override, message: reason })),
  );
  const output = yield* resolveIn(directory, override);
  const nodes = yield* lockedNodesIn(directory, override);
  yield* Effect.annotateCurrentSpan({ "msch.override": override });
  const advisories = yield* auditIn(directory, override);
  return resolutionOf({ peerIssues: peerIssuesIn(output), advisories })(nodes);
}, Effect.scoped);

const judgedProblems = Effect.fn(function* judgedProblems(
  workspace: Workspace,
  keys: readonly LocatedOverride[],
) {
  const { overrides } = workspace;
  const baseline = yield* resolutionWith(workspace, BASELINE_PROBE, withBaselineProbe(overrides));
  const judgeAgainstBaseline = judge(baseline);
  const problemOf = (
    located: LocatedOverride,
  ): Effect.Effect<Option.Option<Problem>, PlatformError.PlatformError, CandidateServices> =>
    resolutionWith(workspace, located.key, withoutOverride(located.key)(overrides)).pipe(
      Effect.map((candidate) =>
        overrideProblem(located)(judgeAgainstBaseline(located.key, candidate)),
      ),
      Effect.catchTag("OverrideResolutionFailed", ({ message }) =>
        Effect.succeedSome(unjudgedOverride(located, message)),
      ),
    );
  const problems = yield* Effect.forEach(keys, problemOf, {
    concurrency: RESOLUTION_CONCURRENCY,
  });
  return Arr.getSomes(problems);
});

const problemsFor = (
  workspace: Workspace,
  keys: Arr.NonEmptyReadonlyArray<LocatedOverride>,
): Effect.Effect<readonly Problem[], PlatformError.PlatformError, CandidateServices> =>
  judgedProblems(workspace, keys).pipe(
    Effect.catchTag("OverrideResolutionFailed", ({ message }) =>
      Effect.succeed([unjudgedOverride(Arr.headNonEmpty(keys), message)]),
    ),
  );

/** @internal */
export const checkOverrides = Effect.fn(function* checkOverrides(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, PNPM_WORKSPACE_FILE);
  const source = yield* fs.readFileString(file).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
  );
  const overrides = yield* workspaceOverrides(root);
  const keys = pipe(
    Option.toArray(source),
    Arr.flatMap((text) => overrideKeysOf(text)(overrides)),
    Arr.map((key): LocatedOverride => ({ ...key, file })),
  );
  if (!Arr.isReadonlyArrayNonEmpty(keys)) {
    return [];
  }
  const files = yield* resolutionFiles(root);
  return yield* unlessPassed(root, files, problemsFor({ root, files, overrides }, keys));
});
