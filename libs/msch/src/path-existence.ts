import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, String as Str, pipe } from "effect";

/**
 * @hime5 msch.path-existence.wildcard-characters
 * @internal
 */
export const WILDCARD_CHARACTERS = ["*", "?", "["] as const;

/** @internal */
export const hasBraceWildcard = (segment: string): boolean =>
  Str.includes("{")(segment) ||
  pipe(
    WILDCARD_CHARACTERS,
    Arr.some((character) => Str.includes(character)(segment)),
  );

/** @hime5 msch.path-existence.separator */
const SEPARATOR = "/";

/** @hime5 msch.path-existence.first */
const FIRST = 0;

/** @internal */
export const existsAt = Effect.fn("existsAt")(function* existsAt(root: string, path: string) {
  const files = yield* RepositoryFiles;
  return yield* files.exists(files.join(root, path));
});

/** @internal */
export const isDirectoryAt = Effect.fn("isDirectoryAt")(function* isDirectoryAt(
  root: string,
  path: string,
) {
  const files = yield* RepositoryFiles;
  const directory = yield* files.isDirectory(files.join(root, path));
  return Option.getOrElse(directory, () => false);
});

/** @internal */
export const staticPrefix = (path: string): string => {
  const wildcardIndex = pipe(
    WILDCARD_CHARACTERS,
    Arr.flatMap((character) => Option.toArray(Str.indexOf(character)(path))),
    Arr.match({
      onEmpty: () => Option.none<number>(),
      onNonEmpty: (indices) => Option.some(Arr.min(Order.Number)(indices)),
    }),
  );
  const prefix = Option.match(wildcardIndex, {
    onNone: () => path,
    onSome: (index) => Str.slice(FIRST, index)(path),
  });
  if (Str.endsWith(SEPARATOR)(prefix)) {
    return Str.slice(FIRST, -SEPARATOR.length)(prefix);
  }
  return prefix;
};

/** @internal */
export const isIgnored = Effect.fn("isIgnored")(function* isIgnored(root: string, path: string) {
  const prefix = staticPrefix(path);
  if (Str.isEmpty(prefix)) {
    return false;
  }
  const files = yield* RepositoryFiles;
  const ignored = yield* files.ignoredPaths(root, [prefix, `${prefix}${SEPARATOR}`]);
  return Arr.isReadonlyArrayNonEmpty(ignored);
});
