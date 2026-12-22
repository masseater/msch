import { readVersionedPackageJson, updatePackageJson } from "@r_masseater/kestrion/npm";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  Console,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schedule,
  Schema,
  pipe,
} from "effect";

import { checkCompat } from "./compat.ts";
import { PUBLISH_FLAGS, onNpm } from "./dependencies.ts";
import { checkExportTargets } from "./export-targets.ts";
import type { VersionedPackageJson } from "./manifest.ts";
import { RELEASE_DIR, writeNative } from "./native-package.ts";
import { pack } from "./pack.ts";

/** @hime5 msch.npm.visible-interval */
const VISIBLE_INTERVAL = "15 seconds";

/** @hime5 msch.npm.visible-tries */
const VISIBLE_TRIES = 40;

const taggedError = Schema.TaggedError;

/** @internal */
export class NotVisibleOnNpm extends taggedError<
  NotVisibleOnNpm,
  { readonly brand: unique symbol }
>()("NotVisibleOnNpm", { message: Schema.String }) {}

/** @internal */
export const untilVisible = Effect.fn(function* untilVisible(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const visible = yield* onNpm({ directory, ...manifest }).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(VISIBLE_INTERVAL),
      until: (published) => published,
      times: VISIBLE_TRIES,
    }),
  );
  if (visible) {
    return visible;
  }
  return yield* NotVisibleOnNpm.make({
    message: `${manifest.name}@${manifest.version} was published but npm does not show it yet`,
  });
});

const verifyPackage = Effect.fn(function* verifyPackage(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const size = pipe(
    Option.fromUndefinedOr(manifest["size-limit"]),
    Option.map(() => "size"),
    Option.toArray,
  );
  const tasks = ["build", "test", ...size];
  yield* Effect.forEach(tasks, (task) => run("vp", ["run", task], { cwd: directory, show: true }), {
    concurrency: 1,
    discard: true,
  });
  yield* checkExportTargets(directory);
  yield* checkCompat(directory, false);
});

const publishNative = Effect.fn(function* publishNative(target: string) {
  const { name, version } = yield* readVersionedPackageJson(target);
  if (yield* onNpm({ directory: target, name, version })) {
    yield* Console.log(`${name}@${version} is already published, skipping`);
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

const publishNatives = Effect.fn(function* publishNatives(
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
  const names = yield* Effect.forEach(written, publishNative, {
    concurrency: 1,
  });
  yield* addOptionalDependencies(directory, names, manifest.version);
});

/** @internal */
export const publishToNpm = Effect.fn(function* publishToNpm(directory: string) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (yield* onNpm({ directory, ...manifest })) {
    return yield* Console.log(`${manifest.name}@${manifest.version} is already published`);
  }
  yield* verifyPackage(directory, manifest);
  yield* publishNatives(directory, manifest);
  const tarball = yield* pack(directory);
  yield* run("npm", ["publish", tarball, ...PUBLISH_FLAGS], { cwd: directory, show: true });
  return yield* untilVisible(directory, manifest);
}, Effect.scoped);
