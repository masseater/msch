import { outputOf, succeeds, writeOutputs } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { onNpm, requirePublishedDependencies } from "./dependencies.ts";
import { publishInOrder } from "./dispatch.ts";
import { environmentOf, goesToNpm, isRoot, isVersioned, releaseName, tagOf } from "./manifest.ts";
import { buildsOf, checksOf, nativeTargetsOf } from "./platforms.ts";
import { tagged, untaggedVersions } from "./tags.ts";

/**
 * Task a workspace defines to run its own steps after a GitHub release is made.
 * @hime5 msch.plan.release-hook
 */
const HOOK = "release:publish";

/**
 * How many workspaces are checked at once for pending publishes.
 * @hime5 msch.plan.concurrency
 */
const PLAN_CONCURRENCY = 4;

/**
 * Asset count of a release with nothing attached.
 * @hime5 msch.plan.none
 */
const NONE = 0;

/**
 * Final slash removed so a workspace directory compares equal to the task graph's package path.
 * @hime5 msch.plan.trailing-slash
 */
const TRAILING_SLASH = /\/$/u;

/** One task of the vp task graph and the workspace it belongs to. */
const Task = Schema.Struct({ package: Schema.String, name: Schema.String });

/** JSON task graph that vp run --json prints. */
const TaskGraph = Schema.fromJsonString(
  Schema.Struct({ workspaceRoot: Schema.String, tasks: Schema.Record(Schema.String, Task) }),
);

/** Operating system and runner label a release build or check job uses. */
const Runner = Schema.Struct({ os: Schema.String, runner: Schema.String });

/** Native build target and the runner it is built on. */
const NativeTarget = Schema.Struct({ target: Schema.String, runner: Schema.String });

/** What the publish workflow does for a workspace: npm, native builds, release, checks and tags. */
const PlanSchema = Schema.Struct({
  directory: Schema.String,
  name: Schema.String,
  version: Schema.String,
  tag: Schema.String,
  environment: Schema.String,
  npm: Schema.Boolean,
  native: Schema.Array(NativeTarget),
  builds: Schema.Array(Runner),
  checks: Schema.Array(Runner),
  release: Schema.Boolean,
  tagged: Schema.Boolean,
  hook: Schema.Boolean,
});

/**
 * Decoded publish plan of a workspace.
 * @internal
 */
export type Plan = typeof PlanSchema.Type;

/** Number of assets attached to a GitHub release, read from gh's JSON output. */
const AssetCount = Schema.fromJsonString(Schema.Finite);

/**
 * Every task of the repository's task graph, read from vp.
 * @internal
 * @hime5 msch.plan.graph-tasks
 */
export const graphTasks = outputOf({ command: "vp", args: ["run", "--json"] }).pipe(
  Effect.flatMap(Schema.decodeEffect(TaskGraph)),
  Effect.map(({ tasks }) => Rec.values(tasks)),
);

/** Names of the tasks one workspace defines. */
const tasksIn = (tasks: readonly (typeof Task.Type)[], directory: string): readonly string[] =>
  pipe(
    tasks,
    Arr.filter((task) => task.package === directory),
    Arr.map(({ name }) => name),
  );

/**
 * Workspace directories that have at least one task.
 * @internal
 */
export const workspacesOf = (tasks: readonly (typeof Task.Type)[]): readonly string[] =>
  pipe(
    tasks,
    Arr.map((task) => task.package),
    Arr.dedupe,
  );

/** Tells whether the current and every older version of a workspace have git tags. */
const allTagged = Effect.fn("publish.allTagged")(function* allTagged(
  directory: string,
  manifest: VersionedPackageJson,
) {
  if (!isVersioned(manifest)) {
    return true;
  }
  const current = yield* tagged(tagOf({ directory, ...manifest }));
  const older = yield* untaggedVersions({ directory, manifest });
  return current && Arr.isReadonlyArrayEmpty(older);
});

/** Normalizes a workspace directory to the form the task graph uses. */
const workspaceOf = (directory: string): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => Str.replace(TRAILING_SLASH, "")(path.normalize(directory))));

/**
 * Tells whether a GitHub release exists for a tag.
 * @internal
 */
export const released = Effect.fn("publish.released")(function* released(tag: string) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  return yield* succeeds({ command: "gh", args: ["release", "view", tag, "--repo", repository] });
});

/**
 * Tells whether a GitHub release exists for a tag and already has assets attached.
 * @internal
 */
export const releasedWithAssets = Effect.fn("publish.releasedWithAssets")(
  function* releasedWithAssets(tag: string) {
    const repository = yield* Config.String("GITHUB_REPOSITORY");
    const view = ["release", "view", tag, "--repo", repository];
    const exists = yield* released(tag);
    if (!exists) {
      return false;
    }
    const count = yield* outputOf({
      command: "gh",
      args: [...view, "--json", "assets", "--jq", ".assets | length"],
    }).pipe(Effect.flatMap(Schema.decodeEffect(AssetCount)));
    return count > NONE;
  },
);

/** Keeps a list when a condition holds and empties it otherwise. */
const keepWhen =
  (kept: boolean) =>
  <Item>(items: readonly Item[]): readonly Item[] =>
    pipe(
      items,
      Arr.filter(() => kept),
    );

/** Tells whether a workspace goes to npm and its current version is not there yet. */
const unpublished = Effect.fn("publish.unpublished")(function* unpublished(
  directory: string,
  manifest: VersionedPackageJson,
) {
  if (!goesToNpm(manifest)) {
    return false;
  }
  return !(yield* onNpm({ directory, ...manifest }));
});

/**
 * Decides whether to publish a workspace to npm, requiring its workspace dependencies to be
 * published first.
 */
const needsNpm = Effect.fn("publish.needsNpm")(function* needsNpm(
  directory: string,
  manifest: VersionedPackageJson,
  workspaces: readonly string[],
) {
  if (!(yield* unpublished(directory, manifest))) {
    return false;
  }
  yield* requirePublishedDependencies({ manifest, workspaces });
  return true;
});

/**
 * Decides whether a workspace needs a GitHub release, which for non-root workspaces only applies
 * when they build assets.
 */
const needsRelease = Effect.fn("publish.needsRelease")(function* needsRelease(
  directory: string,
  manifest: VersionedPackageJson,
  builds: readonly unknown[],
) {
  const tag = tagOf({ directory, ...manifest });
  if (!isVersioned(manifest)) {
    return false;
  }
  if (isRoot(directory)) {
    return !(yield* released(tag));
  }
  if (Arr.isReadonlyArrayEmpty(builds)) {
    return false;
  }
  return !(yield* releasedWithAssets(tag));
});

/** Native targets a package declares, with the runners that build them. */
const nativeOf = (manifest: VersionedPackageJson): readonly (typeof NativeTarget.Type)[] =>
  pipe(
    Option.fromUndefinedOr(manifest.native),
    Option.map(({ targets }) => nativeTargetsOf(targets)),
    Option.getOrElse((): readonly (typeof NativeTarget.Type)[] => []),
  );

/**
 * Works out what the publish workflow must do for one workspace.
 * @internal
 */
export const planOf = Effect.fn("publish.plan")(function* planOf(directory: string) {
  const workspace = yield* workspaceOf(directory);
  const manifest = yield* readVersionedPackageJson(workspace);
  const graph = yield* graphTasks;
  const tasks = tasksIn(graph, workspace);
  const npm = yield* needsNpm(workspace, manifest, workspacesOf(graph));
  const release = yield* needsRelease(workspace, manifest, buildsOf(tasks));
  const built = keepWhen(release || !isVersioned(manifest));
  const tag = tagOf({ directory: workspace, ...manifest });
  return {
    directory: workspace,
    name: releaseName(manifest),
    version: manifest.version,
    tag,
    tagged: yield* allTagged(workspace, manifest),
    environment: environmentOf(manifest),
    npm,
    native: keepWhen(npm)(nativeOf(manifest)),
    builds: built(buildsOf(tasks)),
    checks: built(checksOf(tasks)),
    release,
    hook: release && Arr.contains(tasks, HOOK),
  } satisfies Plan;
});

/** Tells whether the current version of a versioned workspace lacks its git tag. */
const untaggedCurrent = Effect.fn("publish.untaggedCurrent")(function* untaggedCurrent(
  directory: string,
  manifest: VersionedPackageJson,
) {
  if (!isVersioned(manifest)) {
    return false;
  }
  return !(yield* tagged(tagOf({ directory, ...manifest })));
});

/** Tells whether a workspace still has an npm publish, release or tag pending. */
const dueOf = Effect.fn("publish.dueOf")(function* dueOf(
  graph: readonly (typeof Task.Type)[],
  directory: string,
) {
  const manifest = yield* readVersionedPackageJson(directory);
  const builds = buildsOf(tasksIn(graph, directory));
  const [npm, release, untagged] = yield* Effect.all(
    [
      unpublished(directory, manifest),
      needsRelease(directory, manifest, builds),
      untaggedCurrent(directory, manifest),
    ],
    { concurrency: "unbounded" },
  );
  return { directory, manifest, npm, pending: npm || release || untagged };
});

/**
 * Starts the publish workflow, in dependency order, for every workspace with work pending.
 * @internal
 */
export const dispatchPending = Effect.fn("publish.dispatchPending")(function* dispatchPending(
  ref: string,
) {
  const graph = yield* graphTasks;
  const workspaces = yield* Effect.forEach(
    workspacesOf(graph),
    (directory) => dueOf(graph, directory),
    { concurrency: PLAN_CONCURRENCY },
  );
  const due = pipe(
    workspaces,
    Arr.filter(({ pending }) => pending),
  );
  yield* publishInOrder(ref, due);
});

/**
 * Writes a publish plan as a workflow output.
 * @internal
 */
export const writePlan = Effect.fn("publish.writePlan")(function* writePlan(plan: Plan) {
  const encoded = yield* Schema.encodeEffect(Schema.fromJsonString(PlanSchema))(plan);
  yield* Effect.logInfo(encoded);
  yield* writeOutputs({ plan: encoded });
});
