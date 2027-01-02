import { run } from "@r_masseater/node-repo/process";
import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { Console, Effect, Option, Schedule, Schema, pipe } from "effect";

import { checkCompat } from "#/publish-workspace/check-compat/index.ts";
import type { VersionedPackageJson } from "#/publish-workspace/manifest.ts";
import { onNpm } from "#/publish-workspace/read-registry/index.ts";

import { packedToShip } from "./bundled-natives.ts";
import { checkExportTargets } from "./export-targets.ts";
import { PUBLISH_FLAGS } from "./publish-flags.ts";
import { publishNatives } from "./publish-natives.ts";

/** @hime5 msch.npm.visible-interval */
const VISIBLE_INTERVAL = "5 seconds";

/** @hime5 msch.npm.visible-tries */
const VISIBLE_TRIES = 360;

const taggedError = Schema.TaggedError;

/** @internal */
export class NotVisibleOnNpm extends taggedError<
  NotVisibleOnNpm,
  { readonly brand: unique symbol }
>()("NotVisibleOnNpm", { message: Schema.String }) {}

/** @internal */
export const untilVisible = Effect.fn(function* untilVisible(manifest: VersionedPackageJson) {
  const visible = yield* onNpm(manifest).pipe(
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
  yield* checkCompat(directory, "released");
});

/** @internal */
export const publishToNpm = Effect.fn(function* publishToNpm(directory: string) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (yield* onNpm(manifest)) {
    return yield* Console.log(`${manifest.name}@${manifest.version} is already published`);
  }
  yield* verifyPackage(directory, manifest);
  yield* publishNatives(directory, manifest);
  const tarball = yield* packedToShip(directory, manifest);
  yield* run("npm", ["publish", tarball, ...PUBLISH_FLAGS], { cwd: directory, show: true });
  return yield* untilVisible(manifest);
}, Effect.scoped);
