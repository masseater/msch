import { succeeds } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { PUBLIC_REGISTRY } from "#/shared/lib/registries.ts";

import { goesToNpm } from "./manifest.ts";

/**
 * Version prefix pnpm uses for dependencies on sibling workspaces.
 * @hime5 msch.dependencies.workspace-protocol
 */
const WORKSPACE_PROTOCOL = "workspace:";

/**
 * How many sibling manifests and npm lookups run at once while checking dependencies.
 * @hime5 msch.dependencies.read-concurrency
 */
const READ_CONCURRENCY = 8;

/**
 * npm arguments that point a command at the public registry regardless of local configuration.
 * @internal
 * @hime5 msch.dependencies.registry-flags
 */
export const REGISTRY_FLAGS = ["--registry", PUBLIC_REGISTRY] as const;

/**
 * npm publish arguments that attach provenance and make a scoped package public on the public
 * registry.
 * @internal
 * @hime5 msch.dependencies.publish-flags
 */
export const PUBLISH_FLAGS = ["--provenance", "--access", "public", ...REGISTRY_FLAGS] as const;

/**
 * Workspace directory and the package name and version expected on npm.
 * @internal
 */
export interface Published {
  readonly directory: string;
  readonly name: string;
  readonly version: string;
}

/**
 * Asks the public registry whether a given package version has already been published.
 * @internal
 */
export const onNpm = Effect.fn("publish.onNpm")(function* onNpm({
  directory,
  name,
  version,
}: Published) {
  return yield* succeeds({
    command: "npm",
    args: ["view", `${name}@${version}`, "version", ...REGISTRY_FLAGS],
    cwd: directory,
  });
});

/**
 * Local alias of the Schema tagged error constructor used to declare the unpublished-dependencies
 * failure.
 */
const taggedError = Schema.TaggedError;

/** @internal */
export class UnpublishedDependencies extends taggedError<
  UnpublishedDependencies,
  { readonly brand: unique symbol }
>()("UnpublishedDependencies", { message: Schema.String }) {}

/**
 * Lists the runtime dependencies a manifest takes from sibling workspaces through the workspace
 * protocol.
 * @internal
 */
export const workspaceDependencies = (manifest: VersionedPackageJson): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(manifest.dependencies),
    Option.map((dependencies) =>
      pipe(dependencies, Rec.filter(Str.startsWith(WORKSPACE_PROTOCOL)), Rec.keys),
    ),
    Option.getOrElse((): readonly string[] => []),
  );

/**
 * Fails with a message naming every sibling version that is not on npm yet, and succeeds when none
 * is missing.
 */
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

/**
 * Manifest about to be published together with the workspace directories its dependencies may come
 * from.
 * @internal
 */
export interface Dependent {
  readonly manifest: VersionedPackageJson;
  readonly workspaces: readonly string[];
}

/**
 * Reads the sibling workspaces a manifest depends on and fails when any of their npm-bound versions
 * is not published yet.
 */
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

/**
 * Guard run before publishing so a package never reaches npm ahead of the sibling versions it
 * depends on.
 * @internal
 */
export const requirePublishedDependencies = missingDependencies;
