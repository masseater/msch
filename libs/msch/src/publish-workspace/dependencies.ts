import { outputOf } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { PUBLIC_REGISTRY } from "#/registries.ts";

import { captureCommand, classifyNpmView } from "./existence.ts";
import { goesToNpm } from "./manifest.ts";
import { changedSinceRelease } from "./release-changes.ts";
import { followedPaths } from "./served-actions.ts";

/** @hime5 msch.dependencies.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 msch.dependencies.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.dependencies.checked-out-ref */
const CHECKED_OUT = "HEAD";

/**
 * @hime5 msch.dependencies.registry-flags
 * @internal
 */
export const REGISTRY_FLAGS = ["--registry", PUBLIC_REGISTRY] as const;

/** @hime5 msch.dependencies.publish-base-flags */
const PUBLISH_BASE_FLAGS = ["--provenance", "--access", "public"] as const;

/** @internal */
export const PUBLISH_FLAGS = [...PUBLISH_BASE_FLAGS, ...REGISTRY_FLAGS] as const;

/**
 * @hime5 msch.dependencies.published
 * @internal
 */
export interface Published {
  readonly directory: string;
  readonly name: string;
  readonly version: string;
}

/** @internal */
export const onNpm = Effect.fn(function* onNpm({ directory, name, version }: Published) {
  const spec = `${name}@${version}`;
  const result = yield* captureCommand({
    command: "npm",
    args: ["view", spec, "version", "--json", ...REGISTRY_FLAGS],
    cwd: directory,
  });
  return yield* classifyNpmView(result, { spec, version });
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
    [manifest.dependencies, manifest.peerDependencies],
    Arr.flatMap((section) =>
      pipe(
        Option.fromUndefinedOr(section),
        Option.map((entries) =>
          pipe(entries, Rec.filter(Str.startsWith(WORKSPACE_PROTOCOL)), Rec.keys),
        ),
        Option.getOrElse((): readonly string[] => []),
      ),
    ),
    Arr.dedupe,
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

const failWhenChanged = (
  changed: readonly string[],
  manifest: VersionedPackageJson,
): Effect.Effect<void, UnpublishedDependencies> => {
  if (Arr.isReadonlyArrayEmpty(changed)) {
    return Effect.void;
  }
  const names = Arr.join(changed, ", ");
  return Effect.fail(
    UnpublishedDependencies.make({
      message: `${manifest.name} depends on ${names}, which changed since their last release, so their versions on npm lack what ${manifest.name} was built with. Merge the release pull request that raises them; ${manifest.name} is published after them.`,
    }),
  );
};

/** @internal */
export const changedDependencies = Effect.fn(function* changedDependencies(
  ref: string,
  names: readonly string[],
) {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  const head = yield* outputOf({ command: "git", args: ["rev-parse", `${ref}^{commit}`] });
  const followed = yield* followedPaths();
  return yield* changedSinceRelease(head, followed, names);
});

/**
 * @hime5 msch.dependencies.dependent
 * @internal
 */
export interface Dependent {
  readonly manifest: VersionedPackageJson;
  readonly workspaces: readonly string[];
}

const missingDependencies = Effect.fn(function* missingDependencies({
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
  const changed = yield* changedDependencies(
    CHECKED_OUT,
    pipe(
      internal,
      Arr.map(({ name }) => name),
    ),
  );
  yield* failWhenChanged(changed, manifest);
});

/** @internal */
export const requirePublishedDependencies = missingDependencies;
