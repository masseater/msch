import { fetched, publicLookup } from "@r_masseater/msch-workspace/lookup";
import type { npmPublishTimes } from "@r_masseater/msch-workspace/registry-releases";
import { registryRelease } from "@r_masseater/msch-workspace/registry-releases";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import type { HttpClient } from "effect/http";
import { parse } from "semver";

import type { GithubSource, UpstreamSource } from "./upstream-source.ts";

type LookupError = Effect.Error<ReturnType<typeof npmPublishTimes>>;

/** @hime5 msch.released-versions.github */
const GITHUB = "https://github.com/";

/** @hime5 msch.released-versions.refs-listing */
const REFS = ".git/info/refs?service=git-upload-pack";

/** @hime5 msch.released-versions.tag-ref */
const TAG_REF = " refs/tags/";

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

const cleanTag = (raw: string): string => {
  const withoutCaps = Arr.headNonEmpty(Str.split(raw, "\0"));
  return Arr.headNonEmpty(Str.split(withoutCaps, "\r"));
};

const tagsOf = (listing: string): readonly string[] =>
  pipe(
    Str.split(listing, "\n"),
    Arr.flatMap((line) => pipe(Arr.tailNonEmpty(Str.split(line, TAG_REF)), Arr.map(cleanTag))),
  );

const githubVersions = Effect.fn(function* githubVersions({ owner, repo }: GithubSource) {
  const response = yield* fetched(publicLookup(`${GITHUB}${owner}/${repo}${REFS}`));
  const listing = yield* response.text;
  return pipe(
    tagsOf(listing),
    Arr.flatMap((tag) => Option.toArray(versionOfTag(tag))),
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
