import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient } from "effect/http";

import { fetched, githubToken, jsonLookup } from "#/lookup.ts";
import { registryRelease } from "#/registry-releases.ts";
import type { LookupError } from "#/registry-releases.ts";

import type { GithubSource, UpstreamSource } from "./upstream-source.ts";

/** @hime5 msch.released-versions.github-repos-api */
const GITHUB = "https://api.github.com/repos/";

/** @hime5 msch.released-versions.page-size-query */
const PAGE = "per_page=100";

/** @hime5 msch.released-versions.version-at-end */
const VERSION_AT_END = /(?<version>\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u;

/** @hime5 msch.released-versions.releases */
const Releases = Schema.Array(Schema.Struct({ tag_name: Schema.String, draft: Schema.Boolean }));

/** @hime5 msch.released-versions.tags */
const Tags = Schema.Array(Schema.Struct({ name: Schema.String }));

/** @internal */
export const versionOfTag = (tag: string): Option.Option<string> =>
  pipe(Option.fromNullishOr(VERSION_AT_END.exec(tag)), Option.flatMap(groupOf("version")));

const githubLookup = Effect.fn("githubLookup")(function* githubLookup(url: string) {
  const token = yield* githubToken;
  return yield* fetched(jsonLookup({ url, token }));
});

const githubVersions = Effect.fn("githubVersions")(function* githubVersions({
  owner,
  repo,
}: GithubSource) {
  const base = `${GITHUB}${owner}/${repo}`;
  const releases = yield* githubLookup(`${base}/releases?${PAGE}`).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Releases)),
  );
  const released = pipe(
    releases,
    Arr.filter(({ draft }) => !draft),
    Arr.flatMap(({ tag_name: tag }) => Option.toArray(versionOfTag(tag))),
  );
  if (Arr.isReadonlyArrayNonEmpty(released)) {
    return released;
  }
  const tags = yield* githubLookup(`${base}/tags?${PAGE}`).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Tags)),
  );
  return pipe(
    tags,
    Arr.flatMap(({ name }) => Option.toArray(versionOfTag(name))),
  );
});

/** @internal */
export const releasedVersions = (
  source: UpstreamSource,
): Effect.Effect<readonly string[], LookupError, HttpClient.HttpClient> => {
  if (source.kind === "github") {
    return githubVersions(source);
  }
  return registryRelease(source.registry, source.name).pipe(Effect.map(({ versions }) => versions));
};
