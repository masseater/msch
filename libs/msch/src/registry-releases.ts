import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";
import semver from "semver";

import { fetched, publicLookup, sent } from "./lookup.ts";
import { packageLookup } from "./package-routes.ts";

/** @hime5 msch.registry-releases.crates-api */
const CRATES = "https://crates.io/api/v1/crates/";

const DECLARING_SECTIONS = Arr.reverse(RUNTIME_SECTIONS);

/** @hime5 msch.registry-releases.dependencies */
const Dependencies = Schema.Record(Schema.String, Schema.String);

/** @hime5 msch.registry-releases.npm-version */
const NpmVersion = Schema.Record(Schema.String, Schema.Unknown);

const decodeDependencies = Schema.decodeUnknownOption(Dependencies);

/** @hime5 msch.registry-releases.not-found */
const NOT_FOUND = 404;

/** @hime5 msch.registry-releases.not-published */
const NOT_PUBLISHED: Release = { versions: [], latestDependencies: {} };

/** @hime5 msch.registry-releases.npm-packument */
const NpmPackument = Schema.Struct({
  "dist-tags": Schema.StructWithRest(Schema.Struct({ latest: Schema.String }), [
    Schema.Record(Schema.String, Schema.String),
  ]),
  versions: Schema.Record(Schema.String, NpmVersion),
});

/** @hime5 msch.registry-releases.crate */
const Crate = Schema.Struct({
  crate: Schema.Struct({
    max_stable_version: Schema.NullOr(Schema.String),
    newest_version: Schema.String,
  }),
  versions: Schema.Array(Schema.Struct({ num: Schema.String, yanked: Schema.Boolean })),
});

/** @hime5 msch.registry-releases.crate-dependencies */
const CrateDependencies = Schema.Struct({
  dependencies: Schema.Array(Schema.Struct({ crate_id: Schema.String, req: Schema.String })),
});

type NpmVersionType = typeof NpmVersion.Type;

/**
 * @hime5 msch.registry-releases.lookup-error
 * @internal
 */
export type LookupError = HttpClientError.HttpClientError | Schema.SchemaError;

/**
 * @hime5 msch.registry-releases.registry
 * @internal
 */
export type Registry = "npm" | "crate";

/**
 * @hime5 msch.registry-releases.release
 * @internal
 */
export interface Release {
  readonly versions: readonly string[];
  readonly latestDependencies: Readonly<Record<string, string>>;
}

const declaredBy = (version: NpmVersionType): Readonly<Record<string, string>> =>
  pipe(
    DECLARING_SECTIONS,
    Arr.flatMap((section) =>
      pipe(
        decodeDependencies(version[section]),
        Option.map(Rec.toEntries),
        Option.getOrElse((): readonly (readonly [string, string])[] => []),
      ),
    ),
    Rec.fromEntries,
  );

/** @hime5 msch.registry-releases.standard-dist-tags */
const STANDARD_DIST_TAGS: readonly string[] = ["latest", "next", "alpha", "beta", "rc"];

const standardTagVersions = (tags: Readonly<Record<string, string>>): readonly string[] =>
  pipe(
    Rec.toEntries(tags),
    Arr.filter(([tag]) => Arr.contains(STANDARD_DIST_TAGS, tag)),
    Arr.map(([, version]) => version),
  );

const releasedBy = (tags: Readonly<Record<string, string>>): ((version: string) => boolean) => {
  const allowed = standardTagVersions(tags);
  return (version: string): boolean =>
    semver.prerelease(version) === null || Arr.contains(allowed, version);
};

const releaseOfPackument = ({
  "dist-tags": tags,
  versions,
}: typeof NpmPackument.Type): Release => ({
  versions: pipe(Rec.keys(versions), Arr.filter(releasedBy(tags))),
  latestDependencies: pipe(
    Rec.get(versions, tags.latest),
    Option.map(declaredBy),
    Option.getOrElse(() => ({})),
  ),
});

const npmRelease = (name: string): Effect.Effect<Release, LookupError, HttpClient.HttpClient> =>
  sent(packageLookup(name)).pipe(
    Effect.flatMap((response) => {
      if (response.status === NOT_FOUND) {
        return Effect.succeed(NOT_PUBLISHED);
      }
      return HttpClientResponse.filterStatusOk(response).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(NpmPackument)),
        Effect.map(releaseOfPackument),
      );
    }),
  );

const crateRelease = Effect.fn("crateRelease")(function* lookupCrate(name: string) {
  const found = yield* fetched(publicLookup(`${CRATES}${name}`)).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Crate)),
  );
  const latest = found.crate.max_stable_version ?? found.crate.newest_version;
  const { dependencies } = yield* fetched(
    publicLookup(`${CRATES}${name}/${latest}/dependencies`),
  ).pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(CrateDependencies)));
  const release: Release = {
    versions: pipe(
      found.versions,
      Arr.filter(({ yanked }) => !yanked),
      Arr.map(({ num }) => num),
    ),
    latestDependencies: Rec.fromEntries(
      pipe(
        dependencies,
        Arr.map(({ crate_id: crateId, req }) => [crateId, req] as const),
      ),
    ),
  };
  return release;
});

/** @internal */
export const registryRelease = Effect.fn("registryRelease")(function* registryRelease(
  registry: Registry,
  name: string,
) {
  if (registry === "npm") {
    return yield* npmRelease(name);
  }
  return yield* crateRelease(name);
});

/** @hime5 msch.registry-releases.npm-publish-times */
const NpmPublishTimes = Schema.Struct({ time: Schema.Record(Schema.String, Schema.String) });

/** @internal */
export const npmPublishTimes = (
  name: string,
): Effect.Effect<Readonly<Record<string, string>>, LookupError, HttpClient.HttpClient> =>
  fetched(packageLookup(name)).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(NpmPublishTimes)),
    Effect.map(({ time }) => time),
  );
