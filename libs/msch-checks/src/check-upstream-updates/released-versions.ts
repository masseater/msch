import { fetched, githubToken, jsonLookup } from "@r_masseater/msch-workspace/lookup";
import type { npmPublishTimes } from "@r_masseater/msch-workspace/registry-releases";
import { registryRelease } from "@r_masseater/msch-workspace/registry-releases";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient } from "effect/http";
import { parse } from "semver";

import type { GithubSource, UpstreamSource } from "./upstream-source.ts";

type LookupError = Effect.Error<ReturnType<typeof npmPublishTimes>>;

/** @hime5 msch.released-versions.github-repos-api */
const GITHUB = "https://api.github.com/repos/";

/** @hime5 msch.released-versions.page-size-query */
const PAGE = "per_page=100";

/** @hime5 msch.released-versions.releases */
const Releases = Schema.Array(Schema.Struct({ tag_name: Schema.String, draft: Schema.Boolean }));

/** @hime5 msch.released-versions.tags */
const Tags = Schema.Array(Schema.Struct({ name: Schema.String }));

/** @hime5 msch.released-versions.no-build-metadata */
const NO_BUILD_METADATA = 0;

const isAsciiDigit = (ch: string): boolean => ch >= "0" && ch <= "9";

const isExactVersionCandidate = (candidate: string): boolean =>
  pipe(
    Option.fromNullishOr(parse(candidate)),
    Option.exists(({ build, raw }) => build.length === NO_BUILD_METADATA && raw === candidate),
  );

/** @internal */
export const versionOfTag = (tag: string): Option.Option<string> =>
  pipe(
    Arr.fromIterable(tag),
    Arr.map((character, index) => ({ character, index })),
    Arr.filter(({ character }) => isAsciiDigit(character)),
    Arr.map(({ index }) => Str.slice(index)(tag)),
    Arr.findFirst(isExactVersionCandidate),
  );

const githubLookup = Effect.fn(function* githubLookup(url: string) {
  const token = yield* githubToken;
  return yield* fetched(jsonLookup({ url, token }));
});

const githubVersions = Effect.fn(function* githubVersions({ owner, repo }: GithubSource) {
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
