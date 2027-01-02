import { run } from "@r_masseater/node-repo/process";
import { readVersionedPackageJson, updatePackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Console, Effect, Record as Rec, Schema, pipe } from "effect";

import {
  RELEASE_DIR,
  separateNativesOf,
  writeNative,
} from "#/publish-workspace/build-natives/index.ts";
import { changedDependencies } from "#/publish-workspace/changed-dependencies.ts";
import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";
import { builtCommit, onNpm, untilShown } from "#/publish-workspace/read-registry/index.ts";
import type { Version } from "#/publish-workspace/read-registry/index.ts";

import { PUBLISH_FLAGS } from "./publish-flags.ts";

/** @hime5 msch.publish-natives.checked-out-ref */
const CHECKED_OUT = "HEAD";

const taggedError = Schema.TaggedError;

/** @internal */
export class BuiltFromOtherSources extends taggedError<
  BuiltFromOtherSources,
  { readonly brand: unique symbol }
>()("BuiltFromOtherSources", { message: Schema.String }) {}

const sameSources = Effect.fn(function* sameSources(native: Version, owner: string) {
  yield* untilShown(builtCommit(native));
  const changed = yield* changedDependencies(CHECKED_OUT, [owner]);
  if (Arr.isReadonlyArrayNonEmpty(changed)) {
    return yield* BuiltFromOtherSources.make({
      message: `${native.name}@${native.version} is on npm, but ${owner} changed since the commit it was built from. The release pull request raises the version`,
    });
  }
  return yield* Console.log(`${native.name}@${native.version} is already published, skipping`);
});

const publishNative = Effect.fn(function* publishNative(target: string, owner: string) {
  const { name, version } = yield* readVersionedPackageJson(target);
  if (yield* onNpm({ name, version })) {
    yield* sameSources({ name, version }, owner);
    return name;
  }
  yield* run("npm", ["publish", ".", ...PUBLISH_FLAGS], { cwd: target, show: true });
  return name;
});

const addOptionalDependencies = (
  directory: string,
  names: readonly string[],
  version: string,
): ReturnType<typeof updatePackageJson> =>
  updatePackageJson(directory, {
    optionalDependencies: pipe(
      names,
      Arr.map((name): readonly [string, string] => [name, version]),
      Rec.fromEntries,
    ),
  }).pipe(Effect.withSpan("publish.optionalDependencies"));

/** @internal */
export const publishNatives = Effect.fn(function* publishNatives(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const natives = separateNativesOf(manifest);
  if (Arr.isReadonlyArrayEmpty(natives)) {
    return;
  }
  const written = yield* Effect.forEach(
    natives,
    (native) => writeNative(directory, native, { builtIn: RELEASE_DIR, root: directory }),
    { concurrency: 1 },
  );
  const names = yield* Effect.forEach(written, (target) => publishNative(target, manifest.name), {
    concurrency: 1,
  });
  yield* addOptionalDependencies(directory, names, manifest.version);
});
