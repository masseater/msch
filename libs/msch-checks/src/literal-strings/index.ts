import { launchesIn } from "@r_masseater/dravonel";
import { SCRIPT_LANGUAGE } from "@r_masseater/msch-vocabulary";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "rolldown/utils";
import { isMap, isPair, isScalar, isSeq, parseDocument } from "yaml";

const taggedError = Schema.TaggedError;

class ScriptUnreadable extends taggedError<ScriptUnreadable, { readonly brand: unique symbol }>()(
  "ScriptUnreadable",
  { file: Schema.String },
) {}

/** @hime5 msch.literal-strings.located-text */
interface LocatedText {
  readonly index: number;
  readonly text: string;
}

/** @hime5 msch.literal-strings.script */
interface ScriptTree {
  readonly program: unknown;
  readonly offset: number;
}

/** @hime5 msch.literal-strings.script-extensions */
const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".mjsx",
  ".cjs",
  ".cjsx",
  ".ts",
  ".tsx",
  ".mts",
  ".mtsx",
  ".cts",
  ".ctsx",
]);

/** @hime5 msch.literal-strings.json-extensions */
const JSON_EXTENSIONS: ReadonlySet<string> = new Set([".json", ".jsonc"]);

/** @hime5 msch.literal-strings.yaml-extensions */
const YAML_EXTENSIONS: ReadonlySet<string> = new Set([".yaml", ".yml"]);

/** @hime5 msch.literal-strings.shell-extensions */
const SHELL_EXTENSIONS: ReadonlySet<string> = new Set([".sh", ".bash", ".zsh"]);

/** @hime5 msch.literal-strings.jsx-marker */
const JSX_MARKER = "x";

/** @hime5 msch.literal-strings.wrap-offset */
const WRAP_OFFSET = 1;

/** @hime5 msch.literal-strings.start */
const START = 0;

const languageOf = (
  name: string,
): typeof SCRIPT_LANGUAGE.typescript | typeof SCRIPT_LANGUAGE.tsx => {
  if (Str.endsWith(JSX_MARKER)(extname(name))) {
    return SCRIPT_LANGUAGE.tsx;
  }
  return SCRIPT_LANGUAGE.typescript;
};

const parsed = (
  name: string,
  source: string,
  offset: number,
): Effect.Effect<Option.Option<ScriptTree>> =>
  Effect.tryPromise({
    try: () => parse(name, source, { lang: languageOf(name) }),
    catch: () => ScriptUnreadable.make({ file: name }),
  }).pipe(
    Effect.map(({ program }) => Option.some<ScriptTree>({ program, offset })),
    Effect.orElseSucceed(() => Option.none<ScriptTree>()),
  );

/** @internal */
export const scriptOf = (
  name: string,
  source: string,
): Effect.Effect<Option.Option<ScriptTree>> => {
  const extension = extname(name);
  if (SCRIPT_EXTENSIONS.has(extension)) {
    return parsed(name, source, START);
  }
  if (JSON_EXTENSIONS.has(extension)) {
    return parsed(`${name}.ts`, `(${source})`, WRAP_OFFSET);
  }
  return Effect.succeedNone;
};

/** @internal */
export const stringsOfScript = ({ program, offset }: ScriptTree): readonly LocatedText[] =>
  pipe(
    stringsIn(program),
    Arr.map(({ text, start }): LocatedText => ({ index: start - offset, text })),
  );

const scalarText = (node: unknown): Option.Option<LocatedText> => {
  if (!isScalar(node)) {
    return Option.none();
  }
  const first = pipe(Option.fromNullishOr(node.range), Option.flatMap(Arr.head));
  return Option.all({
    text: Option.liftPredicate(node.value, Str.isString),
    index: first,
  });
};

const scalarStrings = (node: unknown): readonly LocatedText[] => {
  if (isScalar(node)) {
    return Option.toArray(scalarText(node));
  }
  if (isPair(node)) {
    return [...scalarStrings(node.key), ...scalarStrings(node.value)];
  }
  if (isMap(node) || isSeq(node)) {
    return pipe(node.items, Arr.flatMap(scalarStrings));
  }
  return [];
};

const offsetOfWord = (source: string, word: string, cursor: number): number => {
  if (Str.isEmpty(word)) {
    return cursor;
  }
  const rest = Str.slice(cursor)(source);
  const relative = Str.indexOf(word)(rest);
  if (Option.isSome(relative)) {
    return cursor + relative.value;
  }
  return pipe(
    Str.indexOf(word)(source),
    Option.getOrElse(() => cursor),
  );
};

const shellWords = (source: string): readonly LocatedText[] => {
  const words = pipe(
    launchesIn(source),
    Arr.flatMap(({ words: commandWords }) => commandWords),
  );
  const [, found] = Arr.mapAccum(words, START, (cursor, text) => {
    const index = offsetOfWord(source, text, cursor);
    return [index + text.length, { index, text } satisfies LocatedText];
  });
  return found;
};

/** @internal */
export const hasStrings = (name: string): boolean => {
  const extension = extname(name);
  return (
    SCRIPT_EXTENSIONS.has(extension) ||
    JSON_EXTENSIONS.has(extension) ||
    YAML_EXTENSIONS.has(extension) ||
    SHELL_EXTENSIONS.has(extension)
  );
};

/** @internal */
export const stringsOf = (name: string, source: string): Effect.Effect<readonly LocatedText[]> => {
  const extension = extname(name);
  if (YAML_EXTENSIONS.has(extension)) {
    return Effect.succeed(scalarStrings(parseDocument(source).contents));
  }
  if (SHELL_EXTENSIONS.has(extension)) {
    return Effect.succeed(shellWords(source));
  }
  return scriptOf(name, source).pipe(
    Effect.map(Option.match({ onNone: () => [], onSome: stringsOfScript })),
  );
};
