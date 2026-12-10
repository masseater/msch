import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/** @hime5 msch.repository-origin.git-suffix */
const GIT_SUFFIX = ".git";

/** @hime5 msch.repository-origin.separator */
const SEPARATOR = "/";

/** @hime5 msch.repository-origin.colon */
const COLON = ":";

/** @hime5 msch.repository-origin.owner-offset */
const OWNER_OFFSET = 2;

/** @hime5 msch.repository-origin.name-offset */
const NAME_OFFSET = 1;

/** @hime5 msch.repository-origin.start */
const START = 0;

/**
 * @hime5 msch.repository-origin.origin-type
 * @internal
 */
export interface Origin {
  readonly owner: string;
  readonly name: string;
}

const rawPathOf = (url: string): string => {
  if (URL.canParse(url)) {
    return new URL(url).pathname;
  }
  const colonIndex = Str.lastIndexOf(COLON)(url);
  if (Option.isSome(colonIndex)) {
    return Str.slice(colonIndex.value + NAME_OFFSET)(url);
  }
  return url;
};

const stripPathSuffixes = (rawPath: string): string => {
  let pathname = rawPath;
  while (Str.endsWith(SEPARATOR)(pathname)) {
    pathname = Str.slice(START, -SEPARATOR.length)(pathname);
  }
  if (Str.endsWith(GIT_SUFFIX)(pathname)) {
    return Str.slice(START, -GIT_SUFFIX.length)(pathname);
  }
  return pathname;
};

/** @internal */
export const originOf = (url: string): Option.Option<Origin> => {
  const parts = pipe(
    stripPathSuffixes(rawPathOf(url)),
    Str.split(SEPARATOR),
    Arr.filter(Str.isNonEmpty),
  );
  if (parts.length < OWNER_OFFSET) {
    return Option.none();
  }
  const owner = Arr.get(parts, parts.length - OWNER_OFFSET);
  const name = Arr.get(parts, parts.length - NAME_OFFSET);
  if (Option.isNone(owner) || Option.isNone(name) || Str.includes(COLON)(owner.value)) {
    return Option.none();
  }
  return Option.some({ owner: owner.value, name: name.value });
};

/** @internal */
export const repositoryOrigin = Effect.fn("repositoryOrigin")(function* repositoryOrigin(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const url = yield* files.originUrl(root);
  return pipe(url, Option.flatMap(originOf));
});

/** @internal */
export const slugOf = ({ owner, name }: Origin): string => `${owner}/${name}`;
