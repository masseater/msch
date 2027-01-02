import { writeOutputs } from "@r_masseater/node-repo/actions";
import { withoutSuffix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Path, Schema, pipe } from "effect";

import { buildsOf, checksOf, nativeTargetsOf } from "#/publish-workspace/build-natives/index.ts";
import { graphTasks, listedAt } from "#/publish-workspace/graph.ts";
import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";
import { environmentOf, isVersioned, releaseName, tagOf } from "#/publish-workspace/manifest.ts";

import { requireNames } from "./missing-names.ts";
import { workOf } from "./verified-work.ts";

/** @hime5 msch.plan.release-hook */
const HOOK = "release:publish";

const withoutTrailingSlash = withoutSuffix("/");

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
  commit: Schema.String,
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

const workspaceOf = (directory: string): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => withoutTrailingSlash(path.normalize(directory))));

const nativeOf = (manifest: VersionedPackageJson): readonly (typeof NativeTarget.Type)[] =>
  pipe(
    Option.fromUndefinedOr(manifest.native),
    Option.map(({ targets }) => nativeTargetsOf(targets)),
    Option.getOrElse((): readonly (typeof NativeTarget.Type)[] => []),
  );

const publishedNative = (npm: boolean, manifest: VersionedPackageJson): Plan["native"] => {
  if (npm) {
    return nativeOf(manifest);
  }
  return [];
};

const runnersOf = (
  runs: boolean,
  buildable: readonly string[],
): Pick<Plan, "builds" | "checks"> => {
  if (runs) {
    return { builds: buildsOf(buildable), checks: checksOf(buildable) };
  }
  return { builds: [], checks: [] };
};

/** @internal */
export const planOf = Effect.fn(function* planOf(directory: string) {
  const workspace = yield* workspaceOf(directory);
  const graph = yield* graphTasks;
  const own = yield* listedAt(graph, workspace);
  const { manifest, tasks } = own;
  const { npm, release, untagged, commit, added } = yield* workOf(graph, own);
  if (npm && isVersioned(manifest)) {
    yield* requireNames(manifest);
  }
  const runners = runnersOf(release || !isVersioned(manifest), Arr.difference(tasks, added));
  return {
    directory: workspace,
    name: releaseName(manifest),
    version: manifest.version,
    tag: tagOf({ directory: workspace, ...manifest }),
    commit: Option.getOrElse(commit, () => ""),
    tagged: !npm && !untagged,
    environment: environmentOf(manifest),
    npm,
    native: publishedNative(npm, manifest),
    ...runners,
    release,
    hook: release && Arr.contains(tasks, HOOK),
  } satisfies Plan;
});

/** @internal */
export const writePlan = Effect.fn(function* writePlan(plan: Plan) {
  const encoded = yield* Schema.encodeEffect(Schema.fromJsonString(PlanSchema))(plan);
  yield* Effect.logInfo(encoded);
  yield* writeOutputs({ plan: encoded });
});
