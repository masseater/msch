import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str } from "effect";

/**
 * Glob characters where the literal part of a path ends.
 * @hime5 msch.path-existence.wildcard
 */
const WILDCARD = /[*?[]/u;

/**
 * Path separator trimmed from the end of a literal prefix.
 * @hime5 msch.path-existence.separator
 */
const SEPARATOR = "/";

/**
 * Start index for slicing a prefix.
 * @hime5 msch.path-existence.first
 */
const FIRST = 0;

/**
 * Tells whether a repository-relative path exists.
 * @internal
 */
export const existsAt = Effect.fn("existsAt")(function* existsAt(root: string, path: string) {
  const files = yield* RepositoryFiles;
  return yield* files.exists(files.join(root, path));
});

/**
 * Tells whether a repository-relative path is a directory, treating unknown as no.
 * @internal
 */
export const isDirectoryAt = Effect.fn("isDirectoryAt")(function* isDirectoryAt(
  root: string,
  path: string,
) {
  const files = yield* RepositoryFiles;
  const directory = yield* files.isDirectory(files.join(root, path));
  return Option.getOrElse(directory, () => false);
});

/**
 * Literal part of a path before its first glob character, without a trailing separator.
 * @internal
 */
export const staticPrefix = (path: string): string => {
  const prefix = Arr.headNonEmpty(Str.split(path, WILDCARD));
  if (Str.endsWith(SEPARATOR)(prefix)) {
    return Str.slice(FIRST, -SEPARATOR.length)(prefix);
  }
  return prefix;
};

/**
 * Tells whether git ignores the literal part of a path, so a missing target there is expected.
 * @internal
 */
export const isIgnored = Effect.fn("isIgnored")(function* isIgnored(root: string, path: string) {
  const prefix = staticPrefix(path);
  if (Str.isEmpty(prefix)) {
    return false;
  }
  const files = yield* RepositoryFiles;
  const ignored = yield* files.ignoredPaths(root, [prefix, `${prefix}${SEPARATOR}`]);
  return Arr.isReadonlyArrayNonEmpty(ignored);
});
