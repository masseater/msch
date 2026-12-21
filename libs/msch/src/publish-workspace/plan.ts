import { outputOf, writeOutputs } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { withoutSuffix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Path, Record as Rec, Schema, pipe } from "effect";

import { raiseBase } from "./bump.ts";
import { onNpm, requirePublishedDependencies } from "./dependencies.ts";
import { ghApiExists, ghApiLookup, npmVersions, repositoryOf } from "./existence.ts";
import { environmentOf, goesToNpm, isRoot, isVersioned, releaseName, tagOf } from "./manifest.ts";
import { buildsOf, checksOf, nativeTargetsOf } from "./platforms.ts";
import { tagged, untaggedVersions } from "./tags.ts";

/** @hime5 msch.plan.release-hook */
const HOOK = "release:publish";

/** @hime5 msch.plan.concurrency */
const PLAN_CONCURRENCY = 4;

/** @hime5 msch.plan.none */
const NONE = 0;

const withoutTrailingSlash = withoutSuffix("/");

/** @hime5 msch.plan.task */
const Task = Schema.Struct({ package: Schema.String, name: Schema.String });

/** @hime5 msch.plan.task-graph */
const TaskGraph = Schema.fromJsonString(
  Schema.Struct({ workspaceRoot: Schema.String, tasks: Schema.Record(Schema.String, Task) }),
);

/** @hime5 msch.plan.runner */
const Runner = Schema.Struct({ os: Schema.String, runner: Schema.String });

/** @hime5 msch.plan.native-target */
const NativeTarget = Schema.Struct({ target: Schema.String, runner: Schema.String });

/** @hime5 msch.plan.plan-schema */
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

/** @internal */
export type Plan = typeof PlanSchema.Type;

/** @hime5 msch.plan.release-assets */
const ReleaseAssets = Schema.fromJsonString(
  Schema.Struct({ assets: Schema.Array(Schema.Unknown) }),
);

/**
 * @hime5 msch.plan.graph-tasks
 * @internal
 */
export const graphTasks = outputOf({ command: "vp", args: ["run", "--json"] }).pipe(
  Effect.flatMap(Schema.decodeEffect(TaskGraph)),
  Effect.map(({ tasks }) => Rec.values(tasks)),
);

const tasksIn = (tasks: readonly (typeof Task.Type)[], directory: string): readonly string[] =>
  pipe(
    tasks,
    Arr.filter((task) => task.package === directory),
    Arr.map(({ name }) => name),
  );

/** @internal */
export const workspacesOf = (tasks: readonly (typeof Task.Type)[]): readonly string[] =>
  pipe(
    tasks,
    Arr.map((task) => task.package),
    Arr.dedupe,
  );

const allTagged = Effect.fn(function* allTagged(directory: string, manifest: VersionedPackageJson) {
  if (!isVersioned(manifest)) {
    return true;
  }
  const current = yield* tagged(tagOf({ directory, ...manifest }));
  const older = yield* untaggedVersions({ directory, manifest });
  return current && Arr.isReadonlyArrayEmpty(older);
});

const workspaceOf = (directory: string): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => withoutTrailingSlash(path.normalize(directory))));

/** @internal */
export const released = Effect.fn(function* released(tag: string) {
  const repository = yield* repositoryOf;
  return yield* ghApiExists(`repos/${repository}/releases/tags/${encodeURIComponent(tag)}`);
});

/** @internal */
export const releasedWithAssets = Effect.fn(function* releasedWithAssets(tag: string) {
  const repository = yield* repositoryOf;
  const found = yield* ghApiLookup(`repos/${repository}/releases/tags/${encodeURIComponent(tag)}`);
  if (Option.isNone(found)) {
    return false;
  }
  const { assets } = yield* Schema.decodeEffect(ReleaseAssets)(found.value);
  return assets.length > NONE;
});

const keepWhen =
  (kept: boolean) =>
  <Item>(items: readonly Item[]): readonly Item[] =>
    pipe(
      items,
      Arr.filter(() => kept),
    );

const unpublished = Effect.fn(function* unpublished(
  directory: string,
  manifest: VersionedPackageJson,
) {
  if (!goesToNpm(manifest)) {
    return false;
  }
  if (yield* onNpm({ directory, ...manifest })) {
    return false;
  }
  const published = yield* npmVersions(directory, manifest.name);
  const base = raiseBase(manifest.version, published);
  if (base !== manifest.version) {
    yield* Effect.logInfo(
      `${manifest.name} ${manifest.version} is behind ${base} on npm, so it waits for the release pull request to raise it`,
    );
    return false;
  }
  return true;
});

const needsNpm = Effect.fn(function* needsNpm(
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

const needsRelease = Effect.fn(function* needsRelease(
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

const nativeOf = (manifest: VersionedPackageJson): readonly (typeof NativeTarget.Type)[] =>
  pipe(
    Option.fromUndefinedOr(manifest.native),
    Option.map(({ targets }) => nativeTargetsOf(targets)),
    Option.getOrElse((): readonly (typeof NativeTarget.Type)[] => []),
  );

/** @internal */
export const planOf = Effect.fn(function* planOf(directory: string) {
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

const untaggedCurrent = Effect.fn(function* untaggedCurrent(
  directory: string,
  manifest: VersionedPackageJson,
) {
  if (!isVersioned(manifest)) {
    return false;
  }
  return !(yield* tagged(tagOf({ directory, ...manifest })));
});

const dueOf = Effect.fn(function* dueOf(graph: readonly (typeof Task.Type)[], directory: string) {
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

/** @internal */
export const pendingDue = Effect.fn(function* pendingDue() {
  const graph = yield* graphTasks;
  const workspaces = yield* Effect.forEach(
    workspacesOf(graph),
    (directory) => dueOf(graph, directory),
    { concurrency: PLAN_CONCURRENCY },
  );
  return pipe(
    workspaces,
    Arr.filter(({ pending }) => pending),
  );
});

/** @internal */
export const writePlan = Effect.fn(function* writePlan(plan: Plan) {
  const encoded = yield* Schema.encodeEffect(Schema.fromJsonString(PlanSchema))(plan);
  yield* Effect.logInfo(encoded);
  yield* writeOutputs({ plan: encoded });
});
