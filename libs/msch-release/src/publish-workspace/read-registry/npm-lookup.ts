import { publicLookup, sentPatiently } from "@r_masseater/msch-workspace/lookup";
import { packageLookup } from "@r_masseater/msch-workspace/package-routes";
import { originOf, slugOf } from "@r_masseater/msch-workspace/repository-origin";
import { Effect, Option, Predicate, Record as Rec, Schema, pipe } from "effect";
import { HttpClientResponse } from "effect/http";

import { ExistenceCheckFailed } from "./existence.ts";

/** @hime5 msch.npm-lookup.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.npm-lookup.uncached */
const UNCACHED = "?write=true";

/** @hime5 msch.npm-lookup.repository */
const Repository = Schema.Struct({ url: Schema.String });

/** @hime5 msch.npm-lookup.attestations */
const Attestations = Schema.Struct({ provenance: Schema.optionalKey(Schema.Unknown) });

/** @hime5 msch.npm-lookup.manifest */
const Manifest = Schema.Struct({
  repository: Schema.optionalKey(Schema.Unknown),
  dist: Schema.Struct({ attestations: Schema.optionalKey(Attestations) }),
});

type PublishedManifest = typeof Manifest.Type;

/** @hime5 msch.npm-lookup.packument */
const Packument = Schema.Struct({
  versions: Schema.optionalKey(Schema.Record(Schema.String, Manifest)),
});

/**
 * @hime5 msch.npm-lookup.version
 * @internal
 */
export interface Version {
  readonly name: string;
  readonly version: string;
}

const decodeRepository = Schema.decodeUnknownOption(Repository);

/** @internal */
export const npmAnswer = Effect.fn(
  function* npmAnswer(url: string) {
    const response = yield* sentPatiently(publicLookup(url));
    if (response.status === NOT_FOUND) {
      return Option.none<HttpClientResponse.HttpClientResponse>();
    }
    return yield* HttpClientResponse.filterStatusOk(response).pipe(Effect.asSome);
  },
  Effect.mapError(({ message }) => ExistenceCheckFailed.make({ message })),
);

/** @internal */
export const publishedManifest = Effect.fn(function* publishedManifest({ name, version }: Version) {
  const answer = yield* npmAnswer(`${packageLookup(name).url}/${version}`);
  if (Option.isNone(answer)) {
    return Option.none<PublishedManifest>();
  }
  return yield* HttpClientResponse.schemaBodyJson(Manifest)(answer.value).pipe(Effect.asSome);
});

/** @internal */
export const publishedManifests = Effect.fn(function* publishedManifests(name: string) {
  const answer = yield* npmAnswer(`${packageLookup(name).url}${UNCACHED}`);
  if (Option.isNone(answer)) {
    return {};
  }
  const { versions } = yield* HttpClientResponse.schemaBodyJson(Packument)(answer.value);
  return versions ?? {};
});

/** @internal */
export const hasName = Effect.fn(function* hasName(name: string) {
  const answer = yield* npmAnswer(`${packageLookup(name).url}${UNCACHED}`);
  return Option.isSome(answer);
});

/** @internal */
export const npmVersions = Effect.fn(function* npmVersions(name: string) {
  const published = yield* publishedManifests(name);
  return Rec.keys(published);
});

/** @internal */
export const onNpm = Effect.fn(function* onNpm(wanted: Version) {
  const published = yield* publishedManifest(wanted);
  return Option.isSome(published);
});

/** @internal */
export const claimsRepository =
  (repository: string) =>
  ({ repository: declared, dist: { attestations = {} } }: PublishedManifest): boolean =>
    Predicate.isNotUndefined(attestations.provenance) &&
    pipe(
      decodeRepository(declared),
      Option.flatMap(({ url }) => originOf(url)),
      Option.exists((origin) => slugOf(origin) === repository),
    );
