import { groupOf } from "@r_masseater/node-repo/text";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient } from "effect/http";

import { fetched, githubToken, jsonLookup } from "#/shared/lib/lookup.ts";
import { registryRelease } from "#/shared/lib/registry-releases.ts";
import type { LookupError } from "#/shared/lib/registry-releases.ts";

import type { GithubSource, UpstreamSource } from "./upstream-source.ts";

/**
 * Base URL of GitHub's REST API for repositories, where releases and tags are read.
 * @hime5 msch.released-versions.github-repos-api
 */
const GITHUB = "https://api.github.com/repos/";

/**
 * Query asking GitHub for the largest page, so one request sees as many releases or tags as
 * possible.
 * @hime5 msch.released-versions.page-size-query
 */
const PAGE = "per_page=100";

/**
 * Matches a semantic version at the end of a tag, so prefixes such as v or a package name are
 * dropped.
 * @hime5 msch.released-versions.version-at-end
 */
const VERSION_AT_END = /(?<version>\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u;

/** Shape of GitHub's release list, reading each tag and whether it is still a draft. */
const Releases = Schema.Array(Schema.Struct({ tag_name: Schema.String, draft: Schema.Boolean }));

/** Shape of GitHub's tag list, reading each tag name. */
const Tags = Schema.Array(Schema.Struct({ name: Schema.String }));

/**
 * Reads the semantic version at the end of a release or tag name, if there is one.
 * @internal
 */
export const versionOfTag = (tag: string): Option.Option<string> =>
  pipe(Option.fromNullishOr(VERSION_AT_END.exec(tag)), Option.flatMap(groupOf("version")));

/** Fetches a GitHub API URL with the token when one is available. */
const githubLookup = Effect.fn("githubLookup")(function* githubLookup(url: string) {
  const token = yield* githubToken;
  return yield* fetched(jsonLookup({ url, token }));
});

/**
 * Versions a GitHub repository has published, from its non-draft releases or, when it has none,
 * from its tags.
 */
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

/**
 * Versions an upstream has published, from GitHub or from its package registry.
 * @internal
 */
export const releasedVersions = (
  source: UpstreamSource,
): Effect.Effect<readonly string[], LookupError, HttpClient.HttpClient> => {
  if (source.kind === "github") {
    return githubVersions(source);
  }
  return registryRelease(source.registry, source.name).pipe(Effect.map(({ versions }) => versions));
};
