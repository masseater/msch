import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { REGISTRY_FLAGS } from "./existence.ts";
import type { VersionedPackageJson } from "./manifest.ts";
import { changedSinceRelease } from "./release-changes.ts";

/** @hime5 msch.dependencies.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

/** @hime5 msch.dependencies.publish-base-flags */
const PUBLISH_BASE_FLAGS = ["--provenance", "--access", "public"] as const;

/**
 * @hime5 msch-release.dependencies.publish-flags
 * @internal
 */
export const PUBLISH_FLAGS = [...PUBLISH_BASE_FLAGS, ...REGISTRY_FLAGS] as const;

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

/** @internal */
export const changedDependencies = Effect.fn(function* changedDependencies(
  ref: string,
  names: readonly string[],
) {
  if (Arr.isReadonlyArrayEmpty(names)) {
    return [];
  }
  const head = yield* run("git", ["rev-parse", `${ref}^{commit}`]);
  return yield* changedSinceRelease(head, names);
});
