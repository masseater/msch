import { decodeVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { packageOf, separateNativesOf } from "#/publish-workspace/build-natives/index.ts";
import type { Bump } from "#/publish-workspace/bump.ts";
import { tagOf } from "#/publish-workspace/manifest.ts";
import { builtCommit, onNpm } from "#/publish-workspace/read-registry/index.ts";
import type { Version } from "#/publish-workspace/read-registry/index.ts";
import type { Package } from "#/publish-workspace/release-package.ts";
import { tagCommit } from "#/publish-workspace/tags.ts";
import type { Tags } from "#/publish-workspace/tags.ts";

import { releaseCommit } from "./release-commit.ts";

/** @hime5 msch.release-start.lookup-concurrency */
const LOOKUP_CONCURRENCY = 8;

/** @hime5 msch.release-start.superseding-bump */
const SUPERSEDING: Bump = "patch";

/**
 * @hime5 msch.release-start.start
 * @internal
 */
export interface Start {
  readonly from: string;
  readonly since: Option.Option<string>;
  readonly least: Option.Option<Bump>;
}

const isSuperseded = ({ out, base, version }: Package): boolean => !out && base !== version;

/** @internal */
export const isWaiting = ({ out, base, version }: Package): boolean => !out && base === version;

const unlessChanged = (from: string, since: Option.Option<string>): Start => ({
  from,
  since,
  least: Option.none(),
});

const nativeVersions = ({ text }: Package): readonly Version[] =>
  pipe(
    Option.toArray(decodeVersionedPackageJson(text)),
    Arr.flatMap(separateNativesOf),
    Arr.map(packageOf),
  );

const publishedNative = Effect.fn(function* publishedNative(pack: Package) {
  const natives = yield* Effect.filter(nativeVersions(pack), onNpm, {
    concurrency: LOOKUP_CONCURRENCY,
  });
  return Arr.head(natives);
});

const nativeStart = Effect.fn(function* nativeStart(pack: Package) {
  const native = yield* publishedNative(pack);
  if (Option.isNone(native)) {
    return Option.none<Start>();
  }
  const since = yield* builtCommit(native.value);
  return Option.some(unlessChanged(pack.version, since));
});

const previousStart = Effect.fn(function* previousStart(
  tags: Tags,
  { directory, name, previous }: Package,
) {
  if (Option.isNone(previous)) {
    return Option.none<Start>();
  }
  const version = previous.value;
  const since = yield* releaseCommit(tags, tagOf({ directory, name, version }), { name, version });
  return Option.some(unlessChanged(version, since));
});

const waitingStart = Effect.fn(function* waitingStart(tags: Tags, pack: Package) {
  const tagged = yield* tagCommit(tags, tagOf(pack));
  if (Option.isSome(tagged)) {
    return Option.some(unlessChanged(pack.version, tagged));
  }
  const native = yield* nativeStart(pack);
  if (Option.isSome(native)) {
    return native;
  }
  return yield* previousStart(tags, pack);
});

/** @internal */
export const startOf = Effect.fn(function* startOf(tags: Tags, pack: Package) {
  if (isWaiting(pack)) {
    return yield* waitingStart(tags, pack);
  }
  if (isSuperseded(pack)) {
    return Option.some<Start>({
      from: pack.base,
      since: Option.none(),
      least: Option.some(SUPERSEDING),
    });
  }
  const since = yield* releaseCommit(tags, tagOf(pack), pack);
  return Option.some(unlessChanged(pack.base, since));
});
