import { baseName, parent, segments } from "@r_masseater/quinvaro/path";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

/** @hime5 msch.caller-texts.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.caller-texts.separator */
const SEPARATOR = "/";

/** @hime5 msch.caller-texts.untracked */
const UNTRACKED_DIRS = new Set(["node_modules", ".git"]);

/** @hime5 msch.caller-texts.not-a-caller */
const NOT_A_CALLER_FILES = new Set(["README.md", "CHANGELOG.md", "pnpm-lock.yaml"]);

/** @hime5 msch.caller-texts.test */
const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

/** @hime5 msch.caller-texts.text-file */
const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".jsonc",
  ".yml",
  ".yaml",
  ".toml",
  ".sh",
  ".md",
  ".mdx",
  ".css",
  ".html",
  ".rs",
]);

/**
 * @hime5 msch.caller-texts.text-file-type
 * @internal
 */
export interface TextFile {
  readonly file: string;
  readonly text: string;
}

/** @hime5 msch.caller-texts.start */
const START = 0;

/** @hime5 msch.caller-texts.last */
const LAST = -1;

/** @internal */
export const isTest = ({ file }: TextFile): boolean => {
  const extension = extname(file);
  if (!CODE_EXTENSIONS.has(extension)) {
    return false;
  }
  const stem = Str.slice(START, file.length - extension.length)(file);
  return Str.endsWith(".test")(stem) || Str.endsWith(".test.fixture")(stem);
};

const isViteHook = (file: string): boolean => {
  const name = baseName(file);
  return (
    baseName(parent(file)) === ".vite-hooks" && Str.isNonEmpty(name) && !Str.includes(".")(name)
  );
};

const isUntracked = (file: string): boolean =>
  pipe(
    segments(file).slice(START, LAST),
    Arr.some((segment) => UNTRACKED_DIRS.has(segment)),
  );

const isCallerText = (file: string): boolean =>
  (TEXT_EXTENSIONS.has(extname(file)) || isViteHook(file)) &&
  !NOT_A_CALLER_FILES.has(baseName(file));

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

/** @hime5 msch.caller-texts.one */
const ONE = 1;

/** @hime5 msch.caller-texts.command-file */
const COMMAND_FILE_EXTENSIONS = new Set([".ts", ".mts", ".cts"]);

const isWordOrHyphen = (char: string): boolean =>
  (char >= "a" && char <= "z") ||
  (char >= "A" && char <= "Z") ||
  (char >= "0" && char <= "9") ||
  char === "_" ||
  char === "-";

const isWordCharAt = (text: string, index: number): boolean =>
  Option.exists(Str.charAt(index)(text), isWordOrHyphen);

const findOccurrence = (
  text: string,
  needle: string,
  matches: (offset: number) => boolean,
): boolean => {
  let cursor = START;
  while (cursor <= text.length) {
    const found = Str.indexOf(needle)(Str.slice(cursor)(text));
    if (Option.isNone(found)) {
      return false;
    }
    const offset = cursor + found.value;
    if (matches(offset)) {
      return true;
    }
    cursor = offset + ONE;
  }
  return false;
};

/** @internal */
export const hasBoundedToken = (text: string, token: string, checkBefore: boolean): boolean =>
  findOccurrence(
    text,
    token,
    (offset) =>
      (!checkBefore || !isWordCharAt(text, offset - ONE)) &&
      !isWordCharAt(text, offset + token.length),
  );

/** @internal */
export const runsCommand =
  (bins: readonly string[]) =>
  (name: string): ((file: TextFile) => boolean) => {
    const variants = pipe(
      bins,
      Arr.flatMap((bin) => [bin, `${bin}.ts`, `${bin}.mts`, `${bin}.cts`]),
    );
    const lineMatches = (line: string): boolean =>
      pipe(
        variants,
        Arr.some((variant) =>
          findOccurrence(
            line,
            variant,
            (offset) =>
              !isWordCharAt(line, offset - ONE) &&
              Option.exists(Str.charAt(offset + variant.length)(line), (char) =>
                Str.isEmpty(Str.trim(char)),
              ) &&
              hasBoundedToken(Str.slice(offset + variant.length + ONE)(line), name, true),
          ),
        ),
      );
    return ({ text }) => pipe(Str.split(text, "\n"), Arr.some(lineMatches));
  };

/** @internal */
export const isSourceFile = ({ file }: TextFile): boolean =>
  new Set([".ts", ".tsx", ".mts", ".cts"]).has(extname(file));

/** @internal */
export const isTsx = ({ file }: TextFile): boolean => extname(file) === ".tsx";

/** @internal */
export const commandFileNameOf = (relative: string): Option.Option<string> => {
  const [dir, file, ...rest] = segments(relative);
  if (dir !== "bin" || Arr.isReadonlyArrayNonEmpty(rest) || Str.isEmpty(file ?? "")) {
    return Option.none();
  }
  const name = file ?? "";
  const extension = extname(name);
  if (!COMMAND_FILE_EXTENSIONS.has(extension)) {
    return Option.none();
  }
  const stem = Str.slice(START, name.length - extension.length)(name);
  return Option.liftPredicate(stem, (value) => Str.isNonEmpty(value) && !Str.includes(".")(value));
};

/** @internal */
export const textsUnder = Effect.fn("textsUnder")(function* textsUnder(
  directory: string,
  label: string,
) {
  const files = yield* RepositoryFiles;
  const walked = yield* files.walkDirectory(directory);
  const tracked = pipe(
    walked,
    Arr.filter((file) => !isUntracked(file)),
  );
  return yield* readTexts(directory, tracked, (file) => `${label}${SEPARATOR}${file}`);
});
