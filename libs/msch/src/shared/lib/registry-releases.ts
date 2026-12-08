import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";
import semver from "semver";

import { fetched, publicLookup, sent } from "./lookup.ts";
import { packageLookup } from "./package-routes.ts";

/**
 * Base URL of the crates.io API that crate releases are looked up from.
 * @hime5 msch.registry-releases.crates-api
 */
const CRATES = "https://crates.io/api/v1/crates/";

/**
 * package.json dependency sections in reverse order, so the section listed first wins when a
 * package is declared twice.
 * @hime5 msch.registry-releases.declaring-sections
 */
const DECLARING_SECTIONS = Arr.reverse(RUNTIME_SECTIONS);

/** Shape of a dependency section: package names mapped to version ranges. */
const Dependencies = Schema.Record(Schema.String, Schema.String);

/**
 * Shape of one version entry of an npm packument, left open except for the sections that are read.
 */
const NpmVersion = Schema.Record(Schema.String, Schema.Unknown);

/** Reads a dependency section of a version entry, or nothing when it is missing or malformed. */
const decodeDependencies = Schema.decodeUnknownOption(Dependencies);

/**
 * HTTP status the npm registry answers for a package that was never published.
 * @hime5 msch.registry-releases.not-found
 */
const NOT_FOUND = 404;

/**
 * Release returned for a package the registry does not know, with no versions and no dependencies.
 * @hime5 msch.registry-releases.not-published
 */
const NOT_PUBLISHED: Release = { versions: [], latestDependencies: {} };

/** Parts of an npm packument that are read: the dist-tags and every published version. */
const NpmPackument = Schema.Struct({
  "dist-tags": Schema.StructWithRest(Schema.Struct({ latest: Schema.String }), [
    Schema.Record(Schema.String, Schema.String),
  ]),
  versions: Schema.Record(Schema.String, NpmVersion),
});

/**
 * Parts of a crates.io crate response that are read: the newest stable version and every version
 * with its yank state.
 */
const Crate = Schema.Struct({
  crate: Schema.Struct({
    max_stable_version: Schema.NullOr(Schema.String),
    newest_version: Schema.String,
  }),
  versions: Schema.Array(Schema.Struct({ num: Schema.String, yanked: Schema.Boolean })),
});

/**
 * Parts of a crates.io dependencies response that are read: each dependency crate and its
 * requirement.
 */
const CrateDependencies = Schema.Struct({
  dependencies: Schema.Array(Schema.Struct({ crate_id: Schema.String, req: Schema.String })),
});

/** Decoded value of one npm version entry. */
type NpmVersionType = typeof NpmVersion.Type;

/**
 * Failures of a registry lookup: the HTTP request or the decoding of its body.
 * @internal
 */
export type LookupError = HttpClientError.HttpClientError | Schema.SchemaError;

/**
 * Package registries an upstream can be looked up in.
 * @internal
 */
export type Registry = "npm" | "crate";

/**
 * Published versions of a package and the dependencies its latest version declares.
 * @internal
 */
export interface Release {
  readonly versions: readonly string[];
  readonly latestDependencies: Readonly<Record<string, string>>;
}

/** Collects the runtime dependencies an npm version declares across its dependency sections. */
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

/**
 * Keeps stable versions and prereleases that a dist-tag points at, dropping untagged prereleases.
 */
const releasedBy =
  (tags: Readonly<Record<string, string>>) =>
  (version: string): boolean =>
    semver.prerelease(version) === null || Arr.contains(Rec.values(tags), version);

/** Reads the released versions and the latest version's dependencies out of an npm packument. */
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

/** Looks up a package on npm, treating a missing package as one with no releases. */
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

/**
 * Looks up a crate on crates.io with its unyanked versions and the dependencies of its newest
 * stable version.
 */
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

/**
 * Looks up the releases of a package in the registry it is published to.
 * @internal
 */
export const registryRelease = Effect.fn("registryRelease")(function* registryRelease(
  registry: Registry,
  name: string,
) {
  if (registry === "npm") {
    return yield* npmRelease(name);
  }
  return yield* crateRelease(name);
});
