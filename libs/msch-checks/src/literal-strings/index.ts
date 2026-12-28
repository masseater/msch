import { SCRIPT_LANGUAGE, YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "rolldown/utils";
import { forEachChild, parse as parseShell } from "unbash";
import type { Command, SyntaxNode, Word } from "unbash";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments } from "yaml";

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

/** @hime5 msch.literal-strings.wrapper-commands */
const WRAPPER_COMMANDS = new Set(["env", "sudo", "command", "nohup", "exec"]);

/** @hime5 msch.literal-strings.shell-commands */
const SHELL_COMMANDS = new Set(["sh", "bash", "zsh"]);

/** @hime5 msch.literal-strings.eval-command */
const EVAL_COMMAND = "eval";

/** @hime5 msch.literal-strings.next */
const NEXT = 1;

/** @hime5 msch.literal-strings.separator */
const SEPARATOR = "/";

const isWordNode = (node: { readonly type: string }): node is Word => node.type === "Word";

const isShortOptionWithC = (word: Word): boolean =>
  Str.startsWith("-")(word.value) &&
  !Str.startsWith("--")(word.value) &&
  Str.includes("c")(Str.slice(NEXT)(word.value));

const isEnvAssignment = (value: string): boolean => {
  const equals = Str.indexOf("=")(value);
  return Option.exists(equals, (at) => at > START);
};

const isWrapperPrefix = (program: string, token: string): boolean =>
  Str.startsWith("-")(token) || (program === "env" && isEnvAssignment(token));

const stripWrappers = (words: readonly Word[]): readonly Word[] => {
  let remaining = words;
  while (remaining.length > START) {
    const head = Arr.head(remaining);
    if (Option.isNone(head)) {
      return [];
    }
    const base = Option.getOrElse(Arr.last(Str.split(SEPARATOR)(head.value.value)), () => "");
    if (!WRAPPER_COMMANDS.has(base)) {
      return remaining;
    }
    remaining = pipe(
      Arr.drop(remaining, NEXT),
      Arr.dropWhile((word) => isWrapperPrefix(base, word.value)),
    );
  }
  return remaining;
};

const commandWordsOf = (command: Command): readonly Word[] => [
  ...Option.toArray(Option.fromUndefinedOr(command.name)),
  ...pipe(command.args, Arr.filter(isWordNode)),
];

const nestedShellTargets = (command: Command): readonly Word[] => {
  const words = stripWrappers(commandWordsOf(command));
  const head = Arr.head(words);
  if (Option.isNone(head)) {
    return [];
  }
  const program = Option.getOrElse(Arr.last(Str.split(SEPARATOR)(head.value.value)), () => "");
  if (program === EVAL_COMMAND) {
    return Arr.drop(words, NEXT);
  }
  if (!SHELL_COMMANDS.has(program)) {
    return [];
  }
  return pipe(
    Arr.drop(words, NEXT),
    Arr.findFirstIndex(isShortOptionWithC),
    Option.flatMap((index) => Arr.get(words, index + NEXT + NEXT)),
    Option.toArray,
  );
};

const collectShellWords = (
  source: string,
  base: number,
  seen: ReadonlySet<string>,
): readonly LocatedText[] => {
  if (Str.isEmpty(source) || seen.has(source)) {
    return [];
  }
  const nextSeen = new Set([...seen, source]);
  const found: LocatedText[] = [];
  const walk = (node: SyntaxNode): void => {
    if (node.type === "Word") {
      found.push({ index: base + node.pos, text: node.value });
    }
    if (node.type === "Command") {
      for (const target of nestedShellTargets(node)) {
        found.push(...collectShellWords(target.value, base + target.pos, nextSeen));
      }
    }
    forEachChild(node, walk);
  };
  walk(parseShell(source));
  return found;
};

/** @internal */
export const shellWordsIn = (source: string, base = START): readonly LocatedText[] =>
  collectShellWords(source, base, new Set());

/** @internal */
export const hasStrings = (name: string): boolean => {
  const extension = extname(name);
  return (
    SCRIPT_EXTENSIONS.has(extension) ||
    JSON_EXTENSIONS.has(extension) ||
    Arr.contains(YAML_EXTENSIONS, extension) ||
    SHELL_EXTENSIONS.has(extension)
  );
};

/** @internal */
export const stringsOf = (name: string, source: string): Effect.Effect<readonly LocatedText[]> => {
  const extension = extname(name);
  if (Arr.contains(YAML_EXTENSIONS, extension)) {
    const documents = Arr.fromIterable(parseAllDocuments(source));
    return Effect.succeed(
      pipe(
        documents,
        Arr.flatMap((document) => scalarStrings(document.contents)),
      ),
    );
  }
  if (SHELL_EXTENSIONS.has(extension)) {
    return Effect.succeed(shellWordsIn(source));
  }
  return scriptOf(name, source).pipe(
    Effect.map(Option.match({ onNone: () => [], onSome: stringsOfScript })),
  );
};
