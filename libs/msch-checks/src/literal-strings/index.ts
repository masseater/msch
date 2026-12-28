import { launchesIn } from "@r_masseater/dravonel";
import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import {
  JSX_MODULE_EXTENSIONS,
  SCRIPT_LANGUAGE,
  SHELL_INTERPRETERS,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "rolldown/utils";
import { forEachChild, parse as parseShell } from "unbash";
import type { SyntaxNode } from "unbash";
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
const ALL_SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  ...SCRIPT_EXTENSIONS,
  ...JSX_MODULE_EXTENSIONS,
]);

/** @hime5 msch.literal-strings.json-extensions */
const JSON_EXTENSIONS: ReadonlySet<string> = new Set([".json", ".jsonc"]);

/** @hime5 msch.literal-strings.shell-extensions */
const SHELL_EXTENSIONS: ReadonlySet<string> = new Set(
  pipe(
    SHELL_INTERPRETERS,
    Arr.map((name) => `.${name}`),
  ),
);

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
  if (ALL_SCRIPT_EXTENSIONS.has(extension)) {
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

/** @internal */
export const scalarText = (node: unknown): Option.Option<LocatedText> => {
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

/** @hime5 msch.literal-strings.next */
const NEXT = 1;

/** @internal */
export const shellStatements = (
  source: string,
): readonly { readonly pos: number; readonly text: string }[] => {
  const statements = parseShell(source).commands;
  return pipe(
    statements,
    Arr.map((statement, index) => {
      const end = pipe(
        Arr.get(statements, index + NEXT),
        Option.match({
          onNone: () => source.length,
          onSome: (next) => next.pos,
        }),
      );
      return { pos: statement.pos, text: Str.slice(statement.pos, end)(source) };
    }),
  );
};

const locatedLaunchTokens = (source: string, base: number): readonly LocatedText[] =>
  pipe(
    shellStatements(source),
    Arr.flatMap(({ pos, text: slice }) =>
      pipe(
        launchesIn(slice),
        Arr.flatMap((launch) => [...launch.words, ...launch.redirects]),
        Arr.filter(Str.isNonEmpty),
        Arr.map((text): LocatedText => {
          const relative = Option.getOrElse(Str.indexOf(text)(slice), () => START);
          return { index: base + pos + relative, text };
        }),
      ),
    ),
  );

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
    if (node.type === "HereDocBody") {
      found.push(...collectShellWords(node.text, base + node.pos, nextSeen));
    }
    forEachChild(node, walk);
  };
  walk(parseShell(source));
  found.push(...locatedLaunchTokens(source, base));
  return found;
};

const dedupeLocated = (items: readonly LocatedText[]): readonly LocatedText[] => {
  const seen = new Set<string>();
  const kept: LocatedText[] = [];
  for (const item of items) {
    const key = `${String(item.index)}:${item.text}`;
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(item);
    }
  }
  return kept;
};

/** @internal */
export const shellWordsIn = (source: string, base = START): readonly LocatedText[] =>
  dedupeLocated(collectShellWords(source, base, new Set()));

/** @internal */
export const hasStrings = (name: string): boolean => {
  const extension = extname(name);
  return (
    ALL_SCRIPT_EXTENSIONS.has(extension) ||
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
