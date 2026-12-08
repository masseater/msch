import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/**
 * How many files are read at once when gathering texts that may call an export.
 * @hime5 msch.caller-texts.read-concurrency
 */
const READ_CONCURRENCY = 64;

/**
 * Path separator joining a label to the files found under a directory.
 * @hime5 msch.caller-texts.separator
 */
const SEPARATOR = "/";

/**
 * Matches installed dependencies and git internals, which are skipped when walking a directory.
 * @hime5 msch.caller-texts.untracked
 */
const UNTRACKED = /(?:^|\/)(?:node_modules|\.git)\//u;

/**
 * Matches readmes, changelogs and the lockfile, whose mentions of a specifier are not uses.
 * @hime5 msch.caller-texts.not-a-caller
 */
const NOT_A_CALLER = /(?:^|\/)(?:README\.md|CHANGELOG\.md|pnpm-lock\.yaml)$/u;

/**
 * Matches test and test support files.
 * @hime5 msch.caller-texts.test
 */
const TEST = /\.test(?:\.support)?\.[cm]?[jt]sx?$/u;

/**
 * Matches source, config, document and git hook files that can refer to a package export.
 * @hime5 msch.caller-texts.text-file
 */
const TEXT_FILE =
  /(?:\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|toml|sh|mdx?|css|html|rs)|(?:^|\/)\.vite-hooks\/[^/.]+)$/u;
/**
 * A file's label and contents, searched for uses of package exports.
 * @internal
 */
export interface TextFile {
  readonly file: string;
  readonly text: string;
}

/**
 * Tells whether a file is a test or test support file, whose uses of its own package do not count.
 * @internal
 */
export const isTest = ({ file }: TextFile): boolean => TEST.test(file);

/** Tells whether a file can hold a use of an export. */
const isCallerText = (file: string): boolean => TEXT_FILE.test(file) && !NOT_A_CALLER.test(file);

/** Reads the files that can hold uses of an export and labels each. */
const readTexts = Effect.fn("readTexts")(function* readTexts(
  root: string,
  listed: readonly string[],
  label: (file: string) => string,
) {
  const files = yield* RepositoryFiles;
  const read = yield* Effect.forEach(
    pipe(listed, Arr.filter(isCallerText)),
    (file) =>
      files
        .readFile(files.join(root, file))
        .pipe(Effect.map(Option.map((text): TextFile => ({ file: label(file), text })))),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(read);
});

/**
 * Reads every file in the repository that can hold a use of an export.
 * @internal
 */
export const ownTexts = Effect.fn("ownTexts")(function* ownTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  return yield* readTexts(root, listed, (file) => file);
});

/**
 * Reads the files under an outside directory, such as another repository, that can hold a use of an
 * export.
 * @internal
 */
export const textsUnder = Effect.fn("textsUnder")(function* textsUnder(
  directory: string,
  label: string,
) {
  const files = yield* RepositoryFiles;
  const walked = yield* files.walkDirectory(directory);
  const tracked = pipe(
    walked,
    Arr.filter((file) => !UNTRACKED.test(file)),
  );
  return yield* readTexts(directory, tracked, (file) => `${label}${SEPARATOR}${file}`);
});
