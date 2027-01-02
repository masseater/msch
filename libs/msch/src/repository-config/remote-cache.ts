import type { originOf } from "@r_masseater/msch-workspace/repository-origin";
import { repositoryOrigin } from "@r_masseater/msch-workspace/repository-origin";
import { Effect, Option, String as Str, pipe } from "effect";

type Origin = Option.Option.Value<ReturnType<typeof originOf>>;

/** @hime5 msch.remote-cache.start */
const START = 0;

/** @hime5 msch.remote-cache.slash */
const SLASH = "/";

const withoutTrailingSlashes = (url: string): string => {
  let trimmed = url;
  while (Str.endsWith(SLASH)(trimmed)) {
    trimmed = Str.slice(START, -SLASH.length)(trimmed);
  }
  return trimmed;
};

const cacheUrlFor =
  (url: string) =>
  ({ name }: Origin): string => {
    const namespace = `${SLASH}${encodeURIComponent(name)}`;
    if (Str.endsWith(namespace)(url)) {
      return url;
    }
    return `${url}${namespace}`;
  };

/** @internal */
export const remoteCacheOf = Effect.fn(function* remoteCacheOf(root: string, given: string) {
  const url = withoutTrailingSlashes(given);
  const origin = yield* repositoryOrigin(root);
  return pipe(
    origin,
    Option.map(cacheUrlFor(url)),
    Option.getOrElse(() => url),
  );
});
