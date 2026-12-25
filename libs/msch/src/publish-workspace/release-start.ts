import { decodeVersionedPackageJson } from "@r_masseater/kestrion/npm";
import { Array as Arr, Effect, Option, pipe } from "effect";

import type { Bump } from "./bump.ts";
import { releaseCommit } from "./history.ts";
import { tagOf } from "./manifest.ts";
import { onNpm } from "./npm-lookup.ts";
import type { Version } from "./npm-lookup.ts";
import { nativeName } from "./platforms.ts";
import { builtCommit } from "./provenance.ts";
import type { Package } from "./release-package.ts";
import { tagCommit } from "./tags.ts";
import type { Tags } from "./tags.ts";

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

const nativeVersions = ({ name, version, text }: Package): readonly Version[] =>
  pipe(
    decodeVersionedPackageJson(text),
    Option.flatMap(({ native }) => Option.fromUndefinedOr(native)),
    Option.map(({ targets }) => targets),
    Option.getOrElse((): readonly string[] => []),
    Arr.map((target): Version => ({ name: nativeName(name, target), version })),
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
