import { RepositoryFiles, nodeRepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/**
 * Selects every gitignore file in the repository.
 * @hime5 msch.ignored-directories.ignore-files
 */
const IGNORE_FILES = ":(glob)**/.gitignore";

/**
 * Separates the parts of a path or glob.
 * @hime5 msch.ignored-directories.separator
 */
const SEPARATOR = "/";

/**
 * Prefix that excludes a glob from a tool's inputs.
 * @hime5 msch.ignored-directories.negation
 */
const NEGATION = "!";

/**
 * Suffix that makes a directory glob cover everything inside it.
 * @hime5 msch.ignored-directories.contents
 */
const CONTENTS = "/**";

/**
 * Directory name of the repository root.
 * @hime5 msch.ignored-directories.root
 */
const ROOT = ".";

/**
 * Prefix that makes a glob match at any depth, as a gitignore entry without a slash does.
 * @hime5 msch.ignored-directories.anywhere
 */
const ANYWHERE = "**/";

/**
 * How many gitignore files are read at once.
 * @hime5 msch.ignored-directories.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Reads a gitignore line that ignores a directory, with whether it is anchored.
 * @hime5 msch.ignored-directories.directory-entry
 */
const DIRECTORY_ENTRY = /^(?<anchor>\/?)(?<name>[^!#/].*)\/$/u;

/**
 * Cache directories that tools write inside node_modules and that no gitignore names.
 * @hime5 msch.ignored-directories.tool-directories
 */
const TOOL_DIRECTORIES = ["**/node_modules/.vite*"];

/**
 * Recognizes a glob that contains wildcards and so cannot be placed by name.
 * @hime5 msch.ignored-directories.wildcard
 */
const WILDCARD = /[*?[]/u;

/** An exclusion pattern handed to a tool, relative to each workspace. */
export interface IgnoredDirectory {
  readonly pattern: string;
  readonly base: "workspace";
}

/** Turns a gitignore directory name into a glob that matches where git would. */
const scopedName = (anchor: string, name: string): string => {
  if (anchor === SEPARATOR || Str.includes(SEPARATOR)(name)) {
    return name;
  }
  return `${ANYWHERE}${name}`;
};

/** Places a glob under the directory of the gitignore that holds it. */
const inDirectory =
  (directory: string) =>
  (glob: string): string => {
    if (directory === ROOT) {
      return glob;
    }
    return `${directory}${SEPARATOR}${glob}`;
  };

/** Turns one gitignore line into a directory glob, if the line ignores a directory. */
const globOf =
  (directory: string) =>
  (line: string): Option.Option<string> => {
    const found = DIRECTORY_ENTRY.exec(Str.trim(line));
    return pipe(
      Option.fromNullishOr(found),
      Option.flatMap(({ groups }) => Option.fromNullishOr(groups)),
      Option.flatMap(({ anchor, name }) =>
        Option.map(Option.fromNullishOr(name), (entry) => scopedName(anchor ?? "", entry)),
      ),
      Option.map(inDirectory(directory)),
    );
  };

/** Builds a pathspec for everything inside a directory glob. */
const contentsOf = (glob: string): string => `:(glob)${glob}${CONTENTS}`;

/**
 * Keeps a glob only when it covers no tracked file, so excluding it hides nothing the repository
 * owns.
 */
const keptGlob = Effect.fn("keptGlob")(function* keptGlob(root: string, glob: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.trackedFiles(root, [contentsOf(glob)]);
  return Option.some(glob).pipe(Option.filter(() => Arr.isReadonlyArrayEmpty(listed)));
});

/** Keeps the globs that cover no tracked file, checking them all in one call when possible. */
const keptGlobs = Effect.fn("keptGlobs")(function* keptGlobs(
  root: string,
  candidates: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.trackedFiles(root, pipe(candidates, Arr.map(contentsOf)));
  if (Arr.isReadonlyArrayEmpty(listed)) {
    return candidates;
  }
  const kept = yield* Effect.forEach(candidates, (glob) => keptGlob(root, glob), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(kept);
});

/** Reads the directory globs of one gitignore file. */
const globsIn = Effect.fn("globsIn")(function* globsIn(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  const toGlob = globOf(files.dirname(file));
  return pipe(
    Option.getOrElse(text, () => ""),
    Str.split("\n"),
    Arr.map(toGlob),
    Arr.getSomes,
  );
});

/** Collects the ignored directories of the repository that hold no tracked files. */
const ignoredGlobs = Effect.fn("ignoredGlobs")(function* ignoredGlobs(root: string) {
  const files = yield* RepositoryFiles;
  const ignoreFiles = yield* files.trackedFiles(root, [IGNORE_FILES]);
  const globs = yield* Effect.forEach(ignoreFiles, (file) => globsIn(root, file), {
    concurrency: 1,
  });
  const kept = yield* keptGlobs(root, Arr.dedupe(Arr.flatten(globs)));
  return Arr.dedupe([...kept, ...TOOL_DIRECTORIES]);
});

/** Turns directory globs into exclusions of the directory and everything inside it. */
const exclusionsOf = (globs: readonly string[]): readonly IgnoredDirectory[] =>
  pipe(
    globs,
    Arr.flatMap((glob): readonly IgnoredDirectory[] => [
      { pattern: `${NEGATION}${glob}`, base: "workspace" },
      { pattern: `${NEGATION}${glob}${CONTENTS}`, base: "workspace" },
    ]),
  );

/** The parent path and name of a directory glob that matches at any depth. */
interface Placement {
  readonly parent: readonly string[];
  readonly name: string;
}

/** Splits a glob that matches at any depth into its parent path and name. */
const placementOf = (glob: string): Option.Option<Placement> =>
  pipe(
    Option.liftPredicate(glob, Str.startsWith(ANYWHERE)),
    Option.map((found) => Str.split(SEPARATOR)(Str.slice(ANYWHERE.length)(found))),
    Option.map((segments) => ({
      parent: Arr.initNonEmpty(segments),
      name: Arr.lastNonEmpty(segments),
    })),
    Option.filter(
      ({ parent }) =>
        Arr.isReadonlyArrayNonEmpty(parent) &&
        !pipe(
          parent,
          Arr.some((segment) => WILDCARD.test(segment)),
        ),
    ),
  );

/** Lists the places in a tracked file's path where a parent path occurs. */
const placesOf =
  (parent: readonly string[]) =>
  (file: string): readonly string[] => {
    const segments = Str.split(SEPARATOR)(file);
    return pipe(
      Arr.makeBy(segments.length - parent.length, (start) => start),
      Arr.filter((start) =>
        pipe(
          parent,
          Arr.every((segment, offset) => segments[start + offset] === segment),
        ),
      ),
      Arr.map((start) => Arr.join(Arr.take(segments, start + parent.length), SEPARATOR)),
    );
  };

/**
 * Replaces globs that match at any depth with the exact places they occur, for tools that do not
 * expand them.
 */
const placedGlobs = Effect.fn("placedGlobs")(function* placedGlobs(
  root: string,
  globs: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const parents = pipe(
    globs,
    Arr.flatMap((glob) => Option.toArray(placementOf(glob))),
    Arr.map(({ parent }) => contentsOf(`${ANYWHERE}${Arr.join(parent, SEPARATOR)}`)),
  );
  const listed = yield* files.trackedFiles(root, Arr.dedupe(parents));
  return pipe(
    globs,
    Arr.flatMap((glob) =>
      Option.match(placementOf(glob), {
        onNone: () => Arr.filter([glob], (kept) => !Str.startsWith(ANYWHERE)(kept)),
        onSome: ({ parent, name }) =>
          pipe(
            listed,
            Arr.flatMap(placesOf(parent)),
            Arr.dedupe,
            Arr.map((place) => `${place}${SEPARATOR}${name}`),
          ),
      }),
    ),
  );
});

/** Collects exclusions for every ignored directory, so tools skip what git skips. */
export const collectIgnoredDirectories = Effect.fn("collectIgnoredDirectories")(
  function* collectIgnoredDirectories(root: string) {
    const globs = yield* ignoredGlobs(root);
    return exclusionsOf(globs);
  },
);

/** Collects exclusions for every ignored directory at the exact places it occurs. */
export const collectPlacedIgnoredDirectories = Effect.fn("collectPlacedIgnoredDirectories")(
  function* collectPlacedIgnoredDirectories(root: string) {
    const globs = yield* ignoredGlobs(root);
    const placed = yield* placedGlobs(root, globs);
    return exclusionsOf(placed);
  },
);

/** Collects exclusions for ignored directories for a config file that runs outside Effect. */
export const ignoredDirectories = (root: string): Promise<readonly IgnoredDirectory[]> =>
  Effect.runPromise(collectIgnoredDirectories(root).pipe(Effect.provide(nodeRepositoryFiles)));
