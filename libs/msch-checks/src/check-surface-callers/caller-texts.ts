import {
  JSON_EXTENSION,
  MARKDOWN_EXTENSION,
  NODE_MODULES_DIRECTORY,
  SCRIPT_EXTENSION,
  SCRIPT_EXTENSIONS,
  TEST_FILE_MARKER,
} from "@r_masseater/glossary";
import {
  CHANGELOG_FILE,
  JSONC_EXTENSION,
  PNPM_LOCK_FILE,
  README_FILE,
  TOML_EXTENSION,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { isIdentChar } from "@r_masseater/msch-workspace/text-position";
import {
  baseName,
  endsWithAny,
  hasExtension,
  parent,
  segments,
  withoutExtension,
} from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

/** @hime5 msch.caller-texts.read-concurrency */
const READ_CONCURRENCY = 64;

/** @hime5 msch.caller-texts.separator */
const SEPARATOR = "/";

/** @hime5 msch.caller-texts.untracked */
const UNTRACKED_DIRS: ReadonlySet<string> = new Set([NODE_MODULES_DIRECTORY, ".git"]);

/** @hime5 msch.caller-texts.not-a-caller */
const NOT_A_CALLER_FILES = new Set([README_FILE, CHANGELOG_FILE, PNPM_LOCK_FILE]);

/** @hime5 msch.caller-texts.code-extensions */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set(SCRIPT_EXTENSIONS);

/** @hime5 msch.caller-texts.extra-text-extensions */
const EXTRA_TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  TOML_EXTENSION,
  ".sh",
  ".mdx",
  ".css",
  ".html",
  ".rs",
]);

const isTextExtension = (extension: string): boolean =>
  CODE_EXTENSIONS.has(extension) ||
  extension === JSON_EXTENSION ||
  extension === JSONC_EXTENSION ||
  extension === MARKDOWN_EXTENSION ||
  Arr.contains(YAML_EXTENSIONS, extension) ||
  EXTRA_TEXT_EXTENSIONS.has(extension);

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

/** @hime5 msch.caller-texts.before-tail */
const BEFORE_TAIL = -1;

/** @internal */
export const isTest = ({ file }: TextFile): boolean =>
  hasExtension(CODE_EXTENSIONS)(file) &&
  endsWithAny([TEST_FILE_MARKER, ".test.fixture"])(withoutExtension(file));

const isViteHook = (file: string): boolean => {
  const name = baseName(file);
  return (
    baseName(parent(file)) === ".vite-hooks" && Str.isNonEmpty(name) && !Str.includes(".")(name)
  );
};

const isUntracked = (file: string): boolean =>
  pipe(
    segments(file).slice(START, BEFORE_TAIL),
    Arr.some((segment) => UNTRACKED_DIRS.has(segment)),
  );

const isCallerText = (file: string): boolean =>
  (isTextExtension(extname(file)) || isViteHook(file)) && !NOT_A_CALLER_FILES.has(baseName(file));

const readTexts = Effect.fn(function* readTexts(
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
export const ownTexts = Effect.fn(function* ownTexts(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  return yield* readTexts(root, listed, (file) => file);
});

/** @hime5 msch.caller-texts.step */
const STEP = 1;

/** @hime5 msch.caller-texts.command-file-extensions */
const COMMAND_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
]);

const isWordOrHyphen = (char: string): boolean => isIdentChar(char) || char === "-";

const isWordCharAt = (text: string, index: number): boolean =>
  Option.exists(Str.charAt(index)(text), isWordOrHyphen);

const findOccurrence = (
  text: string,
  needle: string,
  matches: (offset: number) => boolean,
): boolean => {
  let cursor = START;
  while (cursor <= text.length) {
    const found = Str.indexOf(needle, cursor)(text);
    if (Option.isNone(found)) {
      return false;
    }
    if (matches(found.value)) {
      return true;
    }
    cursor = found.value + STEP;
  }
  return false;
};

/** @hime5 msch.caller-texts.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.caller-texts.line-at */
interface LineAt {
  readonly line: string;
  readonly at: number;
}

const lineAt = (text: string, offset: number): LineAt => {
  const start = pipe(
    Str.lastIndexOf(LINE_BREAK, offset - STEP)(text),
    Option.filter((index) => index < offset),
    Option.match({ onNone: () => START, onSome: (index) => index + STEP }),
  );
  const end = Option.getOrElse(Str.indexOf(LINE_BREAK, offset)(text), () => text.length);
  return { line: Str.slice(start, end)(text), at: offset - start };
};

/** @internal */
export const hasBoundedToken = (text: string, token: string, checkBefore: boolean): boolean =>
  findOccurrence(
    text,
    token,
    (offset) =>
      (!checkBefore || !isWordCharAt(text, offset - STEP)) &&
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
    const runsAt =
      (variant: string) =>
      ({ line, at }: LineAt): boolean =>
        !isWordCharAt(line, at - STEP) &&
        Option.exists(Str.charAt(at + variant.length)(line), (char) =>
          Str.isEmpty(Str.trim(char)),
        ) &&
        hasBoundedToken(Str.slice(at + variant.length + STEP)(line), name, true);
    return ({ text }) =>
      pipe(
        variants,
        Arr.some((variant) =>
          findOccurrence(text, variant, (offset) => runsAt(variant)(lineAt(text, offset))),
        ),
      );
  };

/** @internal */
export const isSourceFile = ({ file }: TextFile): boolean =>
  new Set<string>([
    SCRIPT_EXTENSION.ts,
    SCRIPT_EXTENSION.tsx,
    SCRIPT_EXTENSION.mts,
    SCRIPT_EXTENSION.cts,
  ]).has(extname(file));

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
export const textsUnder = Effect.fn(function* textsUnder(directory: string, label: string) {
  const files = yield* RepositoryFiles;
  const walked = yield* files.walkDirectory(directory);
  const tracked = pipe(
    walked,
    Arr.filter((file) => !isUntracked(file)),
  );
  return yield* readTexts(directory, tracked, (file) => `${label}${SEPARATOR}${file}`);
});
