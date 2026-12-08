import { RUNTIME_SECTIONS } from "@r_masseater/node-repo/kestrion";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient, HttpClientError } from "effect/http";
import semver from "semver";

import { fetched, publicLookup, sent } from "./lookup.ts";
import { packageLookup } from "./package-routes.ts";

/** @hime5 msch.registry-releases.crates-api Base URL of the crates.io API that crate releases are looked up from. */
const CRATES = "https://crates.io/api/v1/crates/";

/** @hime5 msch.registry-releases.declaring-sections package.json dependency sections in reverse order, so the section listed first wins when a package is declared twice. */
const DECLARING_SECTIONS = Arr.reverse(RUNTIME_SECTIONS);

const Dependencies = Schema.Record(Schema.String, Schema.String);

const NpmVersion = Schema.Record(Schema.String, Schema.Unknown);

const decodeDependencies = Schema.decodeUnknownOption(Dependencies);

/** @hime5 msch.registry-releases.not-found HTTP status the npm registry answers for a package that was never published. */
const NOT_FOUND = 404;

/** @hime5 msch.registry-releases.not-published Release returned for a package the registry does not know, with no versions and no dependencies. */
const NOT_PUBLISHED: Release = { versions: [], latestDependencies: {} };

const NpmPackument = Schema.Struct({
  "dist-tags": Schema.StructWithRest(Schema.Struct({ latest: Schema.String }), [
    Schema.Record(Schema.String, Schema.String),
  ]),
  versions: Schema.Record(Schema.String, NpmVersion),
});

const Crate = Schema.Struct({
  crate: Schema.Struct({
    max_stable_version: Schema.NullOr(Schema.String),
    newest_version: Schema.String,
  }),
  versions: Schema.Array(Schema.Struct({ num: Schema.String, yanked: Schema.Boolean })),
});

const CrateDependencies = Schema.Struct({
  dependencies: Schema.Array(Schema.Struct({ crate_id: Schema.String, req: Schema.String })),
});

type NpmVersionType = typeof NpmVersion.Type;

/** @internal */
export type LookupError = HttpClientError.HttpClientError | Schema.SchemaError;

/** @internal */
export type Registry = "npm" | "crate";

/** @internal */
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

const releasedBy =
  (tags: Readonly<Record<string, string>>) =>
  (version: string): boolean =>
    semver.prerelease(version) === null || Arr.contains(Rec.values(tags), version);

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
