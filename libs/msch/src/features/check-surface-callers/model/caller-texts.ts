import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

/** @hime5 msch.caller-texts.read-concurrency How many files are read at once when gathering texts that may call an export. */
const READ_CONCURRENCY = 64;

/** @hime5 msch.caller-texts.separator Path separator joining a label to the files found under a directory. */
const SEPARATOR = "/";

/** @hime5 msch.caller-texts.untracked Matches installed dependencies and git internals, which are skipped when walking a directory. */
const UNTRACKED = /(?:^|\/)(?:node_modules|\.git)\//u;

/** @hime5 msch.caller-texts.not-a-caller Matches readmes, changelogs and the lockfile, whose mentions of a specifier are not uses. */
const NOT_A_CALLER = /(?:^|\/)(?:README\.md|CHANGELOG\.md|pnpm-lock\.yaml)$/u;

/** @hime5 msch.caller-texts.test Matches test and test support files. */
const TEST = /\.test(?:\.support)?\.[cm]?[jt]sx?$/u;

/** @hime5 msch.caller-texts.text-file Matches source, config, document and git hook files that can refer to a package export. */
const TEXT_FILE =
  /(?:\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|toml|sh|mdx?|css|html|rs)|(?:^|\/)\.vite-hooks\/[^/.]+)$/u;
/** @internal */
export interface TextFile {
  readonly file: string;
  readonly text: string;
}

/** @internal */
export const isTest = ({ file }: TextFile): boolean => TEST.test(file);

const isCallerText = (file: string): boolean => TEXT_FILE.test(file) && !NOT_A_CALLER.test(file);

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

/** @internal */
export const ownTexts = Effect.fn("ownTexts")(function* ownTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  return yield* readTexts(root, listed, (file) => file);
});

/** @internal */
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
