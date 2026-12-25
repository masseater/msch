import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

/** @hime5 msch.work-tree-files.unstaged */
const UNSTAGED = [
  "ls-files",
  "-z",
  "--modified",
  "--others",
  "--exclude-standard",
  `--exclude=${NODE_MODULES_DIRECTORY}/`,
];

/** @hime5 msch.work-tree-files.generated */
const GENERATED = ":(attr:linguist-generated)";

/** @hime5 msch.work-tree-files.separator */
const SEPARATOR = "/";

/** @hime5 msch.work-tree-files.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.work-tree-files.presence */
type Presence = "absent" | "file" | "link";

type Files = RepositoryFiles["Service"];

/** @hime5 msch.work-tree-files.presences */
type Presences = ReadonlyMap<string, Presence>;

const presenceOf = Effect.fn(function* presenceOf(file: string) {
  const files = yield* RepositoryFiles;
  const target = yield* files.readLink(file);
  if (Option.isSome(target)) {
    return "link";
  }
  const directory = yield* files.isDirectory(file);
  if (Option.contains(directory, false)) {
    return "file";
  }
  return "absent";
});

const unstagedIn = Effect.fn(function* unstagedIn(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.gitOutput(root, UNSTAGED);
  const names = pipe(
    listed,
    Option.map(Str.split("\0")),
    Option.getOrElse((): readonly string[] => []),
    Arr.filter(Str.isNonEmpty),
  );
  const presences = yield* Effect.forEach(
    names,
    (name) =>
      Effect.map(presenceOf(files.join(root, name)), (presence) => [name, presence] as const),
    { concurrency: READ_CONCURRENCY },
  );
  return new Map<string, Presence>(presences);
});

const under =
  (unstaged: Presences) =>
  (prefix: string): Presences => {
    if (Str.isEmpty(prefix)) {
      return unstaged;
    }
    const start = `${prefix}${SEPARATOR}`;
    return new Map(
      pipe(
        [...unstaged],
        Arr.filter(([name]) => Str.startsWith(start)(name)),
        Arr.map(([name, presence]) => [Str.slice(start.length)(name), presence] as const),
      ),
    );
  };

const linksAmong =
  (unstaged: Presences) =>
  (staged: readonly string[]): readonly string[] => [
    ...pipe(
      staged,
      Arr.filter((name) => !unstaged.has(name)),
    ),
    ...pipe(
      [...unstaged],
      Arr.filter(([, presence]) => presence === "link"),
      Arr.map(([name]) => name),
    ),
  ];

const answeringAsStaged = (
  files: Files,
  unstagedBelow: (directory: string) => Presences,
): Files => {
  const present = (directory: string): ((names: readonly string[]) => readonly string[]) => {
    const unstaged = unstagedBelow(directory);
    return Arr.filter((name) => unstaged.get(name) !== "absent");
  };
  const matchingFiles: Files["matchingFiles"] = (directory, pathspecs) =>
    files.matchingFiles(directory, pathspecs).pipe(Effect.map(present(directory)));
  return RepositoryFiles.of({
    ...files,
    matchingFiles,
    trackedFiles: matchingFiles,
    listedFiles: (directory) => files.listedFiles(directory).pipe(Effect.map(present(directory))),
    ownedFiles: (directory) => files.ownedFiles(directory).pipe(Effect.map(present(directory))),
    linkedFiles: (directory) => {
      const presentLinks = linksAmong(unstagedBelow(directory));
      return files.linkedFiles(directory).pipe(Effect.map(presentLinks));
    },
    generatedFiles: (directory) =>
      matchingFiles(directory, [GENERATED]).pipe(
        Effect.map(Arr.map((name) => files.join(directory, name))),
      ),
  });
};

/** @internal */
export const withWorkTreeFiles = <Value, Failure, Requirements>(
  root: string,
  effect: Effect.Effect<Value, Failure, Requirements>,
): Effect.Effect<Value, Failure, Requirements | RepositoryFiles> =>
  Effect.gen(function* readWorkTree() {
    const files = yield* RepositoryFiles;
    const unstaged = yield* unstagedIn(root);
    const staged = answeringAsStaged(files, (directory) =>
      under(unstaged)(files.relative(root, directory)),
    );
    return yield* Effect.provideService(effect, RepositoryFiles, staged);
  });
