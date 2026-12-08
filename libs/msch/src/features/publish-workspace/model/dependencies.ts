import { succeeds } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { PUBLIC_REGISTRY } from "#/shared/lib/registries.ts";

import { goesToNpm } from "./manifest.ts";

/** @hime5 msch.dependencies.workspace-protocol Version prefix pnpm uses for dependencies on sibling workspaces. */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 msch.dependencies.read-concurrency How many sibling manifests and npm lookups run at once while checking dependencies. */
const READ_CONCURRENCY = 8;

/** @hime5 msch.dependencies.registry-flags npm arguments that point a command at the public registry regardless of local configuration. @internal */
export const REGISTRY_FLAGS = ["--registry", PUBLIC_REGISTRY] as const;

/** @hime5 msch.dependencies.publish-flags npm publish arguments that attach provenance and make a scoped package public on the public registry. @internal */
export const PUBLISH_FLAGS = ["--provenance", "--access", "public", ...REGISTRY_FLAGS] as const;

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
  return yield* succeeds({
    command: "npm",
    args: ["view", `${name}@${version}`, "version", ...REGISTRY_FLAGS],
    cwd: directory,
  });
});

const taggedError = Schema.TaggedError;

/** @internal */
export class UnpublishedDependencies extends taggedError<
  UnpublishedDependencies,
  { readonly brand: unique symbol }
>()("UnpublishedDependencies", { message: Schema.String }) {}

/** @internal */
export const workspaceDependencies = (manifest: VersionedPackageJson): readonly string[] =>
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
export const requirePublishedDependencies = missingDependencies;
