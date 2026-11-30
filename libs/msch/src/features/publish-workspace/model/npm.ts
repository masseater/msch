import { mustSucceed } from "@r_masseater/masseater-utils/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import {
  readVersionedPackageJson,
  updatePackageJson,
} from "@r_masseater/masseater-utils/kestrion/npm";
import type { PackageJsonUnreadable } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Console, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import { brokerCredential } from "./broker.ts";
import { checkCompat } from "./compat.ts";
import { onNpm, publishFlags, publishRegistry } from "./dependencies.ts";
import { checkExportTargets } from "./export-targets.ts";
import { writeNative } from "./native-package.ts";
import { pack } from "./pack.ts";

type Env = Readonly<Record<string, string>>;

const authEnv = Effect.fn("publish.authEnv")(function* authEnv() {
  const token = yield* brokerCredential({ kind: "npm", field: "npmToken" });
  return Option.match(token, {
    onNone: (): Env => ({}),
    onSome: (value): Env => ({ NODE_AUTH_TOKEN: value }),
  });
});

const verifyPackage = Effect.fn("publish.verify")(function* verifyPackage(
  directory: string,
  manifest: VersionedPackageJson,
) {
  const size = pipe(
    Option.fromUndefinedOr(manifest["size-limit"]),
    Option.map(() => "size"),
    Option.toArray,
  );
  const tasks = ["build", "test", ...size];
  yield* Effect.forEach(
    tasks,
    (task) => mustSucceed({ command: "vp", args: ["run", task], cwd: directory }),
    { concurrency: 1, discard: true },
  );
  yield* checkExportTargets(directory);
  yield* checkCompat(directory);
});

const publishNative = Effect.fn("publish.publishNative")(function* publishNative(
  target: string,
  env: Env,
) {
  const registry = yield* publishRegistry;
  const { name, version } = yield* readVersionedPackageJson(target);
  if (yield* onNpm({ directory: target, name, version })) {
    yield* Console.log(`${name}@${version} is already published, skipping`);
    return name;
  }
  yield* mustSucceed({
    command: "npm",
    args: ["publish", ".", ...publishFlags(registry)],
    env,
    cwd: target,
  });
  return name;
});

const addOptionalDependencies = (
  directory: string,
  names: readonly string[],
  version: string,
): Effect.Effect<void, PackageJsonUnreadable> =>
  updatePackageJson(directory, {
    optionalDependencies: pipe(
      names,
      Arr.map((name): readonly [string, string] => [name, version]),
      Rec.fromEntries,
    ),
  }).pipe(Effect.withSpan("publish.optionalDependencies"));

const publishNatives = Effect.fn("publish.publishNatives")(function* publishNatives(
  directory: string,
  manifest: VersionedPackageJson,
  env: Env,
) {
  if (Predicate.isUndefined(manifest.native)) {
    return;
  }
  const { binary, targets } = manifest.native;
  const written = yield* Effect.forEach(
    targets,
    (target) =>
      writeNative(directory, { name: manifest.name, version: manifest.version, binary, target }),
    { concurrency: 1 },
  );
  const names = yield* Effect.forEach(written, (target) => publishNative(target, env), {
    concurrency: 1,
  });
  yield* addOptionalDependencies(directory, names, manifest.version);
});

/** @internal */
export const publishToNpm = Effect.fn("publish.npm")(function* publishToNpm(directory: string) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (yield* onNpm({ directory, ...manifest })) {
    return yield* Console.log(`${manifest.name}@${manifest.version} is already published`);
  }
  yield* verifyPackage(directory, manifest);
  const env = yield* authEnv();
  yield* publishNatives(directory, manifest, env);
  const tarball = yield* pack(directory);
  const registry = yield* publishRegistry;
  return yield* mustSucceed({
    command: "npm",
    args: ["publish", tarball, ...publishFlags(registry)],
    env,
    cwd: directory,
  });
}, Effect.scoped);
