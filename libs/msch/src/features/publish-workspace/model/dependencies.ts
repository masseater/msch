import { succeeds } from "@r_masseater/masseater-utils/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { readVersionedPackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import {
  Array as Arr,
  Effect,
  Option,
  Record as Rec,
  Schedule,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { isPublicRegistry, ownerSettings } from "#/shared/lib/owner-settings.ts";

import { goesToNpm } from "./manifest.ts";

const WORKSPACE_PROTOCOL = "workspace:";
const READ_CONCURRENCY = 8;
const WAIT_INTERVAL = "30 seconds";
const WAIT_ATTEMPTS = 120;
const REPOSITORY_ROOT = ".";
const PUBLIC_FLAGS = ["--provenance", "--access", "public"] as const;

/** @internal */
export const publishRegistry = Effect.map(
  ownerSettings(REPOSITORY_ROOT),
  ({ publishRegistry: registry }) => registry,
);

/** @internal */
export const registryFlags = (registry: string): readonly string[] => ["--registry", registry];

/** @internal */
export const publishFlags = (registry: string): readonly string[] => {
  if (isPublicRegistry(registry)) {
    return [...PUBLIC_FLAGS, ...registryFlags(registry)];
  }
  return registryFlags(registry);
};

/** @internal */
export interface Published {
  readonly directory: string;
  readonly name: string;
  readonly version: string;
}

/** @internal */
export const onNpm = Effect.fn("publish.onNpm")(function* onNpm({
  directory,
  name,
  version,
}: Published) {
  const registry = yield* publishRegistry;
  return yield* succeeds({
    command: "npm",
    args: ["view", `${name}@${version}`, "version", ...registryFlags(registry)],
    cwd: directory,
  });
});

const taggedError = Schema.TaggedError;

/** @internal */
export class UnpublishedDependencies extends taggedError<
  UnpublishedDependencies,
  { readonly brand: unique symbol }
>()("UnpublishedDependencies", { message: Schema.String }) {}

const workspaceDependencies = (manifest: VersionedPackageJson): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(manifest.dependencies),
    Option.map((dependencies) =>
      pipe(dependencies, Rec.filter(Str.startsWith(WORKSPACE_PROTOCOL)), Rec.keys),
    ),
    Option.getOrElse((): readonly string[] => []),
  );

const failWhenMissing = (
  missing: readonly Published[],
  manifest: VersionedPackageJson,
): Effect.Effect<void, UnpublishedDependencies> => {
  if (Arr.isReadonlyArrayEmpty(missing)) {
    return Effect.void;
  }
  const names = pipe(
    missing,
    Arr.map(({ directory, name, version }) => `${name}@${version} (${directory})`),
    Arr.join(", "),
  );
  return Effect.fail(
    UnpublishedDependencies.make({
      message: `${manifest.name} depends on versions that are not on npm yet. Publish them first: ${names}`,
    }),
  );
};

/** @internal */
export interface Dependent {
  readonly manifest: VersionedPackageJson;
  readonly workspaces: readonly string[];
}

const missingDependencies = Effect.fn("publish.missingDependencies")(function* missingDependencies({
  manifest,
  workspaces,
}: Dependent) {
  const wanted = workspaceDependencies(manifest);
  const siblings = yield* Effect.forEach(
    workspaces,
    (directory) =>
      readVersionedPackageJson(directory).pipe(Effect.map((found) => ({ directory, ...found }))),
    { concurrency: READ_CONCURRENCY },
  );
  const internal = pipe(
    siblings,
    Arr.filter((sibling) => Arr.contains(wanted, sibling.name) && goesToNpm(sibling)),
  );
  const missing = yield* Effect.filter(
    internal,
    (sibling) => onNpm(sibling).pipe(Effect.map((published) => !published)),
    { concurrency: READ_CONCURRENCY },
  );
  yield* failWhenMissing(missing, manifest);
});

/** @internal */
export const requirePublishedDependencies = (
  dependent: Dependent,
): ReturnType<typeof missingDependencies> =>
  missingDependencies(dependent).pipe(
    Effect.tapError((missing) => Effect.logInfo(`waiting: ${missing.message}`)),
    Effect.retry({
      schedule: Schedule.spaced(WAIT_INTERVAL),
      times: WAIT_ATTEMPTS,
      while: Schema.is(UnpublishedDependencies),
    }),
  );
