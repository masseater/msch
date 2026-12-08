import { lockedPackageIds, updateWorkspaceManifest } from "@r_masseater/node-repo/kestrion/pnpm";
import type { Problem } from "@r_masseater/repo-kit/problem";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { overrideProblem } from "./override-findings.ts";
import { unlessPassed } from "./override-records.ts";
import {
  BASELINE_PROBE,
  advisoriesIn,
  judge,
  overrideKeysOf,
  peerIssuesIn,
  resolutionOf,
  withBaselineProbe,
  withoutOverride,
  workspaceOverrides,
} from "./override-resolution.ts";
import type { OverrideKey, Overrides } from "./override-resolution.ts";

/**
 * pnpm workspace manifest, where overrides are declared and findings point.
 * @hime5 msch.overrides.workspace-file
 */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/**
 * pnpm lockfile that dependency resolution rewrites.
 * @hime5 msch.overrides.lockfile
 */
const LOCKFILE = "pnpm-lock.yaml";

/**
 * Tracked files that affect dependency resolution, copied into a scratch directory to resolve
 * without each override.
 * @hime5 msch.overrides.resolution-files
 */
const RESOLUTION_FILES = ["*package.json", WORKSPACE_FILE, LOCKFILE, ".npmrc", "patches/*"];

/**
 * How many trial resolutions run at once, kept low because each runs a full lockfile install.
 * @hime5 msch.overrides.resolution-concurrency
 */
const RESOLUTION_CONCURRENCY = 2;

/**
 * Exit code of an install that resolved.
 * @hime5 msch.overrides.succeeded
 */
const SUCCEEDED = 0;

/** Schema constructor for the tagged failure raised when a trial resolution fails. */
const taggedError = Schema.TaggedError;

class OverrideResolutionFailed extends taggedError<
  OverrideResolutionFailed,
  { readonly brand: unique symbol }
>()("OverrideResolutionFailed", { override: Schema.String, output: Schema.String }) {}

/** Ways resolving the dependencies without one override can fail. */
type CandidateFailure = OverrideResolutionFailed | PlatformError.PlatformError;

/** Services needed to resolve the dependencies in a scratch copy. */
type CandidateServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/** Repository root, its resolution files and the overrides it declares. */
interface Workspace {
  readonly root: string;
  readonly files: readonly string[];
  readonly overrides: Overrides;
}

/** Decodes a process output stream into one string. */
const textOf = <Failure>(
  stream: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> => stream.pipe(Stream.decodeText(), Stream.mkString);

/** Resolves the lockfile only in a directory and fails with the output when install fails. */
const resolveIn = Effect.fn("resolveIn")(function* resolveIn(directory: string, override: string) {
  const handle = yield* ChildProcess.make(
    "vp",
    [
      "install",
      "--lockfile-only",
      "--ignore-scripts",
      "--",
      "--link-workspace-packages",
      "--reporter=ndjson",
    ],
    { cwd: directory, env: { CI: "true" }, extendEnv: true, stdin: "ignore" },
  );
  const [output, status] = yield* Effect.all([textOf(handle.all), handle.exitCode], {
    concurrency: "unbounded",
  });
  if (Number(status) !== SUCCEEDED) {
    return yield* OverrideResolutionFailed.make({ override, output });
  }
  return output;
});

/** Runs a security audit in a directory and reads its advisories. */
const auditIn = Effect.fn("auditIn")(function* auditIn(directory: string) {
  const handle = yield* ChildProcess.make("vp", ["pm", "audit", "--json"], {
    cwd: directory,
    extendEnv: true,
    stdin: "ignore",
  });
  const [report] = yield* Effect.all([textOf(handle.stdout), handle.exitCode], {
    concurrency: "unbounded",
  });
  return advisoriesIn(report);
}, Effect.scoped);

/** Lists the git-tracked files that influence dependency resolution. */
const trackedResolutionFiles = Effect.fn("trackedResolutionFiles")(function* trackedFiles(
  root: string,
) {
  const handle = yield* ChildProcess.make("git", ["ls-files", "-z", "--", ...RESOLUTION_FILES], {
    cwd: root,
  });
  const listed = yield* textOf(handle.stdout);
  return pipe(Str.split(listed, "\0"), Arr.filter(Str.isNonEmpty));
}, Effect.scoped);

/** Copies the resolution files of the repository into a scratch directory. */
const copyFiles = Effect.fn("copyFiles")(function* copyFiles(
  workspace: Workspace,
  directory: string,
) {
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

/** Reads the locked package ids from the lockfile in a directory. */
const depPathsIn = (
  directory: string,
  override: string,
): Effect.Effect<readonly string[], OverrideResolutionFailed> =>
  lockedPackageIds(directory).pipe(
    Effect.mapBoth({
      onSuccess: Option.getOrElse((): readonly string[] => []),
      onFailure: ({ reason }) => OverrideResolutionFailed.make({ override, output: reason }),
    }),
  );

/**
 * Resolves dependencies with a given set of overrides in a scratch copy and records peer issues,
 * advisories and locked packages.
 */
const resolutionWith = Effect.fn("resolutionWith")(function* resolutionWith(
  workspace: Workspace,
  override: string,
  overrides: Overrides,
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-overrides-" });
  yield* copyFiles(workspace, directory);
  yield* updateWorkspaceManifest(directory, { overrides: { ...overrides } }).pipe(
    Effect.mapError(({ reason }) => OverrideResolutionFailed.make({ override, output: reason })),
  );
  const output = yield* resolveIn(directory, override);
  const depPaths = yield* depPathsIn(directory, override);
  yield* Effect.annotateCurrentSpan({ "msch.override": override });
  const advisories = yield* auditIn(directory);
  return resolutionOf({ peerIssues: peerIssuesIn(output), advisories })(depPaths);
}, Effect.scoped);

/**
 * Compares each override's removal against the baseline and reports overrides that no longer change
 * anything.
 */
const problemsFor = Effect.fn("problemsFor")(function* problemsFor(
  workspace: Workspace,
  keys: readonly OverrideKey[],
) {
  const path = yield* Path.Path;
  const { root, overrides } = workspace;
  const baseline = yield* resolutionWith(workspace, BASELINE_PROBE, withBaselineProbe(overrides));
  const judgeAgainstBaseline = judge(baseline);
  const file = path.join(root, WORKSPACE_FILE);
  const problemOf = (
    located: OverrideKey,
  ): Effect.Effect<Option.Option<Problem>, CandidateFailure, CandidateServices> =>
    resolutionWith(workspace, located.key, withoutOverride(located.key)(overrides)).pipe(
      Effect.map((candidate) =>
        overrideProblem({ ...located, file })(judgeAgainstBaseline(located.key, candidate)),
      ),
    );
  const problems = yield* Effect.forEach(keys, problemOf, {
    concurrency: RESOLUTION_CONCURRENCY,
  });
  return Arr.getSomes(problems);
});

/**
 * Reports pnpm overrides that can be removed because resolving without them yields the same result.
 * @internal
 */
export const checkOverrides = Effect.fn("checkOverrides")(function* checkOverrides(root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = yield* fs.readFileString(path.join(root, WORKSPACE_FILE)).pipe(Effect.option);
  const overrides = yield* workspaceOverrides(root);
  const keys = pipe(
    source,
    Option.map((text) => overrideKeysOf(text)(overrides)),
    Option.getOrElse((): readonly OverrideKey[] => []),
  );
  if (!Arr.isReadonlyArrayNonEmpty(keys)) {
    return [];
  }
  const files = yield* trackedResolutionFiles(root);
  return yield* unlessPassed(root, files, problemsFor({ root, files, overrides }, keys));
});
