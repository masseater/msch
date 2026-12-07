import { outputOf } from "@r_masseater/masseater-utils/github-workflow";
import { runtimeDependencyNames } from "@r_masseater/masseater-utils/kestrion";
import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { readVersionedPackageJson } from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Config, Console, Effect, Option, Record as Rec, pipe } from "effect";

import { IncompatiblePackage } from "./compat-manifest.ts";
import { tarballsFor, workspaceTarballs, workspacesBeside } from "./compat-workspace.ts";
import type { LocalPackage } from "./compat-workspace.ts";
import { checkConsumer } from "./consumer-build.ts";
import type { Build } from "./consumer-build.ts";
import {
  listRepositories,
  manifestsOf,
  mentionsAny,
  remoteOf,
  visibleConsumers,
} from "./consumer-repositories.ts";
import type { Consumer } from "./consumer-repositories.ts";

const MANIFEST_READ_CONCURRENCY = 4;

/** @internal */
export type Known = Readonly<Record<string, Readonly<{ manifest: VersionedPackageJson }>>>;

/** @internal */
export const dependentsOf =
  (known: Known) =>
  (names: readonly string[]): readonly string[] => {
    const reached = pipe(
      known,
      Rec.filter(({ manifest }) =>
        pipe(
          runtimeDependencyNames(manifest),
          Arr.some((name) => Arr.contains(names, name)),
        ),
      ),
      Rec.keys,
    );
    const added = pipe(
      reached,
      Arr.filter((name) => !Arr.contains(names, name)),
    );
    if (Arr.isReadonlyArrayEmpty(added)) {
      return names;
    }
    return dependentsOf(known)([...names, ...added]);
  };

const tokenOf = Config.option(Config.String("GITHUB_APP_TOKEN"));

const selfOf = Effect.fn("consumers.self")(function* selfOf() {
  const given = yield* Config.option(Config.String("GITHUB_REPOSITORY"));
  if (Option.isSome(given)) {
    return given.value;
  }
  const url = yield* outputOf({ command: "git", args: ["remote", "get-url", "origin"] });
  return Option.getOrElse(remoteOf(url), () => "");
});

const nativesOf = (local: readonly LocalPackage[]): Readonly<Record<string, readonly string[]>> =>
  pipe(
    local,
    Arr.map(({ name, tarballs }): readonly [string, readonly string[]] => [
      name,
      pipe(
        Rec.keys(tarballs),
        Arr.filter((entry) => entry !== name),
      ),
    ]),
    Rec.fromEntries,
  );

const builtOf = Effect.fn("consumers.built")(function* builtOf(directories: readonly string[]) {
  const built = yield* Effect.forEach(
    directories,
    (directory) =>
      readVersionedPackageJson(directory).pipe(
        Effect.flatMap((manifest) => workspaceTarballs(directory, manifest)),
      ),
    { concurrency: 1 },
  );
  const local = Arr.flatten(built);
  return { tarballs: tarballsFor({})(local), natives: nativesOf(local) } satisfies Build;
});

const mentioning = Effect.fn("consumers.mentioning")(function* mentioning(
  candidates: readonly Consumer[],
  names: readonly string[],
  token: Option.Option<string>,
) {
  return yield* Effect.filter(
    candidates,
    (consumer) => manifestsOf(token)(consumer).pipe(Effect.map(mentionsAny(names))),
    { concurrency: MANIFEST_READ_CONCURRENCY },
  );
});

const namesAffected = Effect.fn("consumers.affected")(function* namesAffected(
  directories: readonly string[],
) {
  const [first = "."] = directories;
  const known = yield* workspacesBeside(first);
  const own = yield* Effect.forEach(
    directories,
    (directory) => readVersionedPackageJson(directory).pipe(Effect.map(({ name }) => name)),
    { concurrency: 1 },
  );
  return dependentsOf(known)(own);
});

const unlisted = Effect.fn("consumers.unlisted")(function* unlisted() {
  const inCi = yield* Config.Boolean("GITHUB_ACTIONS").pipe(Config.withDefault(false));
  if (inCi) {
    return yield* IncompatiblePackage.make({
      message:
        "The consumers of the new build could not be listed, or the token sees no other repository of the owner, so none of them was checked",
    });
  }
  return yield* Console.log("consumers skipped: no GitHub access to list them");
});

const failing = Effect.fn("consumers.failing")(function* failing(
  found: readonly Consumer[],
  build: Build,
  token: Option.Option<string>,
) {
  const reasons = yield* Effect.forEach(
    found,
    (consumer) => checkConsumer({ consumer, build, token }),
    { concurrency: 1 },
  );
  return Arr.getSomes(reasons);
});

const candidatesOf = Effect.fn("consumers.candidates")(function* candidatesOf(
  token: Option.Option<string>,
) {
  const listed = yield* listRepositories(token);
  if (Option.isNone(listed)) {
    return Option.none<readonly Consumer[]>();
  }
  const self = yield* selfOf();
  return visibleConsumers(listed.value)(self);
});

const consumersAffected = Effect.fn("consumers.found")(function* consumersAffected(
  directories: readonly string[],
  token: Option.Option<string>,
) {
  const candidates = yield* candidatesOf(token);
  if (Option.isNone(candidates)) {
    return Option.none<readonly Consumer[]>();
  }
  const names = yield* namesAffected(directories);
  const found = yield* mentioning(candidates.value, names, token);
  const listedNames = pipe(
    found,
    Arr.map(({ fullName }) => fullName),
  );
  yield* Console.log(`consumers: ${Arr.join(listedNames, ", ")}`);
  return Option.some(found);
});

const verified = Effect.fn("consumers.verified")(function* verified(
  directories: readonly string[],
  found: readonly Consumer[],
  token: Option.Option<string>,
) {
  const build = yield* builtOf(directories);
  const broken = yield* failing(found, build, token);
  if (Arr.isReadonlyArrayNonEmpty(broken)) {
    return yield* IncompatiblePackage.make({
      message: `The new build breaks its consumers:\n${Arr.join(broken, "\n")}`,
    });
  }
  return yield* Effect.void;
});

/** @internal */
export const checkConsumers = Effect.fn("publish.consumers")(function* checkConsumers(
  directories: readonly string[],
) {
  if (Arr.isReadonlyArrayEmpty(directories)) {
    return yield* Effect.void;
  }
  const token = yield* tokenOf;
  const found = yield* consumersAffected(directories, token);
  if (Option.isNone(found)) {
    return yield* unlisted();
  }
  return yield* verified(directories, found.value, token);
}, Effect.scoped);
