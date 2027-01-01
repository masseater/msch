import { Effect, Option, Predicate, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { remoteCacheOf } from "#/remote-cache/index.ts";

type Cache = NonNullable<NonNullable<UserConfig["run"]>["cache"]>;

type CacheSettings = Exclude<Cache, boolean>;

const cacheIn = ({ run }: UserConfig): Option.Option<CacheSettings> =>
  pipe(
    Option.fromUndefinedOr(run),
    Option.flatMap(({ cache }) => Option.fromUndefinedOr(cache)),
    Option.filter((cache): cache is CacheSettings => Predicate.isObject(cache)),
  );

/** @internal */
export const withRemoteCache = Effect.fn(function* withRemoteCache(
  root: string,
  given: UserConfig,
) {
  const cache = Option.getOrElse(cacheIn(given), (): CacheSettings => ({}));
  const { remote = {} } = cache;
  if (Predicate.isUndefined(remote.url)) {
    return given;
  }
  const url = yield* remoteCacheOf(root, remote.url);
  const shared: UserConfig = {
    ...given,
    run: { ...given.run, cache: { ...cache, remote: { ...remote, url } } },
  };
  return shared;
});
