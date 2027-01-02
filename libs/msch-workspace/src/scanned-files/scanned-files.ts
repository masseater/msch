import { JSON_EXTENSION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import {
  JSONC_EXTENSION,
  JSX_MODULE_EXTENSIONS,
  SHELL_INTERPRETERS,
  TOML_EXTENSION,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.scanned-files.json-extensions */
const JSON_EXTENSIONS: readonly string[] = [JSON_EXTENSION, JSONC_EXTENSION];

/** @internal */
export const isJsonExtension = (extension: string): boolean =>
  Arr.contains(JSON_EXTENSIONS, extension);

/** @hime5 msch.scanned-files.scanned-extensions */
const SCANNED_EXTENSIONS = new Set([
  ...SCRIPT_EXTENSIONS,
  ...JSX_MODULE_EXTENSIONS,
  ...JSON_EXTENSIONS,
  TOML_EXTENSION,
  ...YAML_EXTENSIONS,
  ...pipe(
    SHELL_INTERPRETERS,
    Arr.map((name) => `.${name}`),
  ),
  ".fish",
  ".rs",
  ".cs",
  ".csx",
  ".go",
  ".mk",
]);

/** @hime5 msch.scanned-files.scanned-names */
const SCANNED_NAMES = new Set(["Makefile", "justfile", ".tool-versions"]);

/** @hime5 msch.scanned-files.lockfile-suffixes */
const LOCKFILE_SUFFIXES = [".lock", "-lock.json", "-lock.yaml", "-lock.yml"];

/** @hime5 msch.scanned-files.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.scanned-files.listed-type */
interface Listed {
  readonly name: string;
  readonly file: string;
}

/** @internal */
export const matchesContainerKind = (lower: string, kind: string): boolean =>
  lower === kind || Str.startsWith(`${kind}.`)(lower) || Str.endsWith(`.${kind}`)(lower);

/** @internal */
export const isContainerfileName = (name: string): boolean => {
  const lower = Str.toLowerCase(baseName(name));
  return matchesContainerKind(lower, "dockerfile") || matchesContainerKind(lower, "containerfile");
};

const isScannedFile = (name: string): boolean => {
  const base = baseName(name);
  if (SCANNED_EXTENSIONS.has(extname(base)) || SCANNED_NAMES.has(base)) {
    return true;
  }
  if (isContainerfileName(base)) {
    return true;
  }
  return Str.isNonEmpty(base) && !Str.includes(".")(base);
};

const isLockfile = (name: string): boolean => {
  const base = baseName(name);
  return pipe(
    LOCKFILE_SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(base)),
  );
};

export const isScannedText = ({ name }: Listed): boolean =>
  isScannedFile(name) && !isLockfile(name);

export const isToolVersions = ({ name }: Listed): boolean => {
  const base = baseName(name);
  if (base === ".tool-versions") {
    return true;
  }
  let withoutDot = base;
  if (Str.startsWith(".")(base)) {
    withoutDot = Str.slice(".".length)(base);
  }
  return (
    withoutDot === "mise.toml" ||
    (Str.startsWith("mise.")(withoutDot) && Str.endsWith(TOML_EXTENSION)(withoutDot))
  );
};

/** @internal */
export const listedFiles = Effect.fn(function* listedFiles(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.ownedFiles(root);
  return pipe(
    names,
    Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
  );
});

/** @internal */
export const presentFiles = Effect.fn(function* presentFiles(listed: readonly Listed[]) {
  const files = yield* RepositoryFiles;
  return yield* pipe(
    listed,
    Effect.filter(({ file }) => files.exists(file)),
  );
});

/** @internal */
export const scanText = Effect.fn(function* scanText<Found>(
  listed: readonly Listed[],
  foundIn: (entry: Listed, source: string) => readonly Found[],
) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    listed,
    (entry) =>
      files.readFile(entry.file).pipe(
        Effect.map(
          Option.match({
            onNone: (): readonly Found[] => [],
            onSome: (source) => foundIn(entry, source),
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

/** @internal */
export const scanTextWith = Effect.fn(function* scanTextWith<Found>(
  listed: readonly Listed[],
  foundIn: (entry: Listed, source: string) => Effect.Effect<readonly Found[]>,
) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    listed,
    (entry) =>
      files.readFile(entry.file).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed<readonly Found[]>([]),
            onSome: (source) => foundIn(entry, source),
          }),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});

/** @hime5 msch.scanned-files.read-file */
interface ReadFile extends Listed {
  readonly source: string;
}

/** @internal */
export const problemsInFiles = Effect.fn(function* problemsInFiles(
  root: string,
  names: readonly string[],
  problemsIn: (read: ReadFile) => readonly Problem[],
) {
  const files = yield* RepositoryFiles;
  const found = yield* Effect.forEach(
    names,
    (name) => {
      const file = files.join(root, name);
      return files.readFile(file).pipe(
        Effect.map(
          Option.match({
            onNone: (): readonly Problem[] => [],
            onSome: (source) => problemsIn({ file, name, source }),
          }),
        ),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
