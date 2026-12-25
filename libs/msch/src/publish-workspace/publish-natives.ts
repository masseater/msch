import { readVersionedPackageJson, updatePackageJson } from "@r_masseater/kestrion/npm";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Console, Effect, Predicate, Record as Rec, Schema, pipe } from "effect";

import { PUBLISH_FLAGS, changedDependencies } from "./dependencies.ts";
import type { VersionedPackageJson } from "./manifest.ts";
import { RELEASE_DIR, writeNative } from "./native-package.ts";
import { onNpm } from "./npm-lookup.ts";
import type { Version } from "./npm-lookup.ts";
import { builtCommit, untilShown } from "./provenance.ts";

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
  if (Predicate.isUndefined(manifest.native)) {
    return;
  }
  const { binary, targets, executable } = manifest.native;
  const written = yield* Effect.forEach(
    targets,
    (target) =>
      writeNative(
        directory,
        { name: manifest.name, version: manifest.version, binary, target, executable },
        { builtIn: RELEASE_DIR, root: directory },
      ),
    { concurrency: 1 },
  );
  const names = yield* Effect.forEach(written, (target) => publishNative(target, manifest.name), {
    concurrency: 1,
  });
  yield* addOptionalDependencies(directory, names, manifest.version);
});
